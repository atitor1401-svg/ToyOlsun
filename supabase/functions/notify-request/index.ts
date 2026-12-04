import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Called by the app right after a customer posts a package request. Finds the
// approved partners serving the requested categories and queues one push per
// partner (push-worker delivers it). Only generic text is sent (no customer
// data), and the caller must be a signed-in user. With request_id the request
// must belong to the caller; builds up to 1.2.1 send only the categories, and
// then the caller's newest request is used, so the push is not repeated when
// the database (P0-4 cut-over) has already queued it for the same recipients.
// The service role stays server-side (env), never in the app.
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
    const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // Require a signed-in caller.
    const jwt = (req.headers.get('Authorization') || '').replace('Bearer ', '');
    const asUser = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: `Bearer ${jwt}` } } });
    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { ...cors, 'Content-Type': 'application/json' } });

    const reply = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    const input = await req.json();
    let requestId = Number.isInteger(input.request_id) ? input.request_id as number : null;
    const admin = createClient(SUPABASE_URL, SERVICE);
    if (requestId === null) {
      const { data: latest, error } = await admin.from('customer_request').select('id')
        .eq('customer_id', user.id).gte('created_at', new Date(Date.now() - 120_000).toISOString())
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      requestId = latest?.id ?? null;
    }

    let categories: string[] = Array.isArray(input.categories) ? input.categories.map(String) : [];
    if (requestId !== null) {
      const { data: request, error } = await admin.from('customer_request')
        .select('id, customer_request_item(category)').eq('id', requestId).eq('customer_id', user.id).maybeSingle();
      if (error) throw error;
      if (!request) return reply({ error: 'forbidden' }, 403);
      categories = (request.customer_request_item || []).map((i: { category: string }) => i.category);
    }
    if (categories.length === 0) return reply({ error: 'categories required' }, 400);

    const { data: svcs, error: svcError } = await admin.from('service').select('owner_id').in('category', categories).eq('status', 'approved');
    if (svcError) throw svcError;
    let ownerIds = [...new Set((svcs || []).map((s: { owner_id: string }) => s.owner_id).filter((id: string) => id && id !== user.id))];
    // With envelopes (P0-4) only the request's recipients are told.
    if (requestId !== null) {
      const { data: envelopes, error } = await admin.from('request_recipient').select('partner_id').eq('request_id', requestId);
      if (error) console.warn('No envelopes yet:', error.message);
      else ownerIds = [...new Set((envelopes || []).map((e: { partner_id: string }) => e.partner_id))];
    }

    // Without a request id, repeats within the same minute count as one.
    const key = requestId !== null ? `request:${requestId}`
      : `request_legacy:${user.id}:${[...categories].sort().join(',')}:${Math.floor(Date.now() / 60000)}`;
    for (const ownerId of ownerIds) {
      const { error } = await admin.rpc('enqueue_notification', {
        p_recipient: ownerId, p_type: 'request', p_payload: requestId !== null ? { id: requestId } : {},
        p_title: 'Yeni paket sorğusu 📦', p_body: 'Xidmətinizə uyğun yeni sorğu var — təklif verin!',
        p_dedupe_key: `${key}:${ownerId}`,
      });
      if (error) throw error;
    }
    return reply({ queued: ownerIds.length });
  } catch (error) {
    return new Response(JSON.stringify({ error: String((error as any)?.message || error) }), { status: 500, headers: { ...cors, 'Content-Type': 'application/json' } });
  }
});
