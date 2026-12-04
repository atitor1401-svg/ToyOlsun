// Sends queued notifications (public.notification_outbox) through Expo, stores
// tickets, checks receipts and switches off dead tokens. Server only: the
// caller must present the service_role key (database trigger / schedule).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { processDeletionJobs } from "../_shared/deletionJobs.ts";
import { BATCH, buildMessages, chunk, nextState, readReceipt, readTickets, type Notification, type Outcome } from "./logic.ts";

const EXPO = 'https://exp.host/--/api/v2/push';
const RUN_BUDGET_MS = 100_000;
const RECEIPT_AFTER_MS = 15 * 60_000;
const RECEIPT_GIVE_UP_MS = 24 * 60 * 60_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function expo(path: string, body: unknown): Promise<{ status: number; json: any }> {
  try {
    const res = await fetch(`${EXPO}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  } catch (error) {
    console.warn(`Expo ${path} unreachable:`, String(error));
    return { status: 0, json: null };
  }
}

function must<T extends { error: any }>(result: T): T {
  if (result.error) throw result.error;
  return result;
}

async function record(db: any, outboxId: number, outcomes: Outcome[]) {
  if (!outcomes.length) return;
  const now = new Date().toISOString();
  must(await db.from('notification_delivery').upsert(
    outcomes.map((o) => ({ outbox_id: outboxId, token: o.token, status: o.status, ticket_id: o.ticket_id, error: o.error, updated_at: now })),
    { onConflict: 'outbox_id,token' },
  ));
  await markTokens(db, outcomes);
}

async function markTokens(db: any, outcomes: Outcome[]) {
  for (const o of outcomes) {
    if (!o.error || o.status === 'retry') continue;
    must(await db.from('push_tokens')
      .update({ last_error: o.error, ...(o.deactivate ? { is_active: false } : {}) })
      .eq('token', o.token));
  }
}

async function send(db: any, n: Notification) {
  let after = '';
  let needsRetry = false;
  let lastError: string | null = null;
  for (;;) {
    const { data } = must(await db.rpc('notification_tokens', { p_outbox_id: n.id, p_after: after, p_limit: 500 }));
    const tokens: string[] = (data || []).map((r: { token: string }) => r.token);
    if (!tokens.length) break;
    after = tokens[tokens.length - 1];
    for (const part of chunk(tokens, BATCH)) {
      const res = await expo('send', buildMessages(n, part));
      const outcomes = readTickets(part, res.status, res.json);
      await record(db, n.id, outcomes);
      needsRetry ||= outcomes.some((o) => o.status === 'retry');
      lastError = outcomes.find((o) => o.error)?.error ?? lastError;
    }
  }
  const state = nextState(n.attempts, needsRetry);
  must(await db.from('notification_outbox').update({
    status: state.status,
    last_error: lastError,
    ...(state.next_attempt_at ? { next_attempt_at: state.next_attempt_at } : {}),
    ...(state.status === 'sent' ? { sent_at: new Date().toISOString() } : {}),
  }).eq('id', n.id));
}

async function checkReceipts(db: any): Promise<number> {
  const { data } = must(await db.from('notification_delivery')
    .select('id, outbox_id, token, ticket_id, created_at')
    .eq('status', 'ticketed')
    .lt('updated_at', new Date(Date.now() - RECEIPT_AFTER_MS).toISOString())
    .order('updated_at').limit(900));
  const rows: any[] = data || [];
  if (!rows.length) return 0;
  const res = await expo('getReceipts', { ids: rows.map((r) => r.ticket_id) });
  if (res.status !== 200 || !res.json?.data) return 0; // asked again next run
  const now = new Date().toISOString();
  let checked = 0;
  for (const row of rows) {
    const o = readReceipt(row.token, res.json.data[row.ticket_id]);
    const expired = !o && Date.now() - Date.parse(row.created_at) > RECEIPT_GIVE_UP_MS;
    // Rows without a receipt are only touched, so they go to the back of the line.
    must(await db.from('notification_delivery')
      .update({ status: o?.status ?? (expired ? 'expired' : 'ticketed'), error: o?.error ?? null, updated_at: now })
      .eq('id', row.id));
    if (o) { await markTokens(db, [o]); checked++; }
  }
  return checked;
}

serve(async (req) => {
  const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!SERVICE || (req.headers.get('Authorization') || '') !== `Bearer ${SERVICE}`) return json({ error: 'Unauthorized' }, 401);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, SERVICE);
  const started = Date.now();
  let processed = 0;
  try {
    while (Date.now() - started < RUN_BUDGET_MS) {
      const { data } = must(await db.rpc('claim_notifications', { p_limit: 10 }));
      const batch = (data || []) as Notification[];
      if (!batch.length) break;
      for (const n of batch) {
        try {
          await send(db, n);
          processed++;
        } catch (error) {
          // Stays 'sending'; picked up again when the lease runs out.
          console.error(`notification ${n.id} failed:`, error);
        }
      }
    }
    const receipts = await checkReceipts(db);
    // Retries files of deleted accounts and videos.
    let files: unknown = null;
    try { files = await processDeletionJobs(db); } catch (e) { console.error('file deletion failed:', e); }
    return json({ processed, receipts, files });
  } catch (error) {
    console.error('push-worker failed:', error);
    return json({ error: String((error as any)?.message ?? error), processed }, 500);
  }
});
