// Pure rules of the push worker (no network, no database) so they can be tested.

export const BATCH = 100;
export const MAX_ATTEMPTS = 6;

export interface Notification {
  id: number;
  type: string;
  payload: Record<string, unknown> | null;
  title: string;
  body: string;
  attempts: number;
}

export interface Outcome {
  token: string;
  status: 'ticketed' | 'delivered' | 'retry' | 'error';
  ticket_id: string | null;
  error: string | null;
  deactivate: boolean;
}

export function chunk<T>(items: T[], size = BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// data carries only the type and an identifier, never personal data.
export function buildMessages(n: Notification, tokens: string[]) {
  const id = n.payload?.id;
  return tokens.map((to) => ({
    to,
    title: n.title,
    body: n.body,
    sound: 'toyolsun.wav',
    channelId: 'toyolsun',
    priority: 'high',
    data: id === undefined || id === null ? { type: n.type } : { type: n.type, id },
  }));
}

const outcome = (token: string, status: Outcome['status'], error: string | null = null, ticket: string | null = null): Outcome =>
  ({ token, status, error, ticket_id: ticket, deactivate: error === 'DeviceNotRegistered' });

/** httpStatus 0 = the request never got an answer. */
export function readTickets(tokens: string[], httpStatus: number, json: any): Outcome[] {
  const temporary = httpStatus === 0 || httpStatus === 429 || httpStatus >= 500;
  const data = json?.data;
  if (httpStatus !== 200 || !Array.isArray(data)) {
    const reason = String(json?.errors?.[0]?.code ?? `http_${httpStatus}`);
    return tokens.map((t) => outcome(t, temporary || httpStatus === 200 ? 'retry' : 'error', reason));
  }
  return tokens.map((t, i) => {
    const ticket = data[i];
    if (ticket?.status === 'ok' && ticket.id) return outcome(t, 'ticketed', null, ticket.id);
    const reason = String(ticket?.details?.error ?? ticket?.message ?? 'no_ticket');
    return outcome(t, reason === 'MessageRateExceeded' ? 'retry' : 'error', reason);
  });
}

/** null = Expo has no receipt yet. */
export function readReceipt(token: string, receipt: any): Outcome | null {
  if (!receipt) return null;
  if (receipt.status === 'ok') return outcome(token, 'delivered');
  return outcome(token, 'error', String(receipt.details?.error ?? receipt.message ?? 'unknown'));
}

/** What happens to the notification after one attempt. */
export function nextState(attempts: number, needsRetry: boolean, now = Date.now()) {
  if (!needsRetry) return { status: 'sent' as const, next_attempt_at: null };
  if (attempts >= MAX_ATTEMPTS) return { status: 'failed' as const, next_attempt_at: null };
  const delaySeconds = 30 * 2 ** (attempts - 1); // 30 s, 1, 2, 4, 8 min
  return { status: 'pending' as const, next_attempt_at: new Date(now + delaySeconds * 1000).toISOString() };
}
