// Where a tapped notification leads. Pure rules (no React, no Supabase) so they
// can be unit-tested. The server check named in `check` must pass before the
// screen is opened; anything unknown or not allowed leaves the app where it is.

export type PushRole = 'customer' | 'partner';

export interface PortalTarget {
    tab: string;
    conversationId?: number;
    nonce: number; // a new value for every tap
}

export interface Check {
    table: 'conversations' | 'orders' | 'service' | 'customer_request' | 'request_offer';
    match: Record<string, string | number>;
}

export type Route =
    | { kind: 'service'; id: number }
    | { kind: 'portal'; role: PushRole; tab: string; conversationId?: number; check: Check | null };

export interface PushData { type: string; id: number | null }

export function parsePushData(data: unknown): PushData | null {
    if (!data || typeof data !== 'object') return null;
    const { type, id } = data as { type?: unknown; id?: unknown };
    if (typeof type !== 'string') return null;
    const n = typeof id === 'number' || typeof id === 'string' ? Number(id) : NaN;
    return { type, id: Number.isSafeInteger(n) && n > 0 ? n : null };
}

export function routeFor(push: PushData, userId: string | null, role: PushRole | null): Route | null {
    const { type, id } = push;
    if (type === 'service') return id ? { kind: 'service', id } : null; // public catalogue page
    if (!userId || !role) return null;

    const portal = (need: PushRole, tab: string, check: Check | null, conversationId?: number): Route | null =>
        role === need ? { kind: 'portal', role, tab, check, ...(conversationId ? { conversationId } : {}) } : null;

    // Sent by older server code without an identifier.
    if (type === 'request' && !id) return portal('partner', 'requests', null);
    if (!id) return null;

    switch (type) {
        case 'message':
            return portal(role, 'messages', { table: 'conversations', match: { id, [`${role}_id`]: userId } }, id);
        case 'order':
            return portal('partner', 'orders', { table: 'orders', match: { id, service_owner_id: userId } });
        case 'order_contacted':
            return portal('customer', 'orders', { table: 'orders', match: { id, customer_id: userId } });
        case 'service_approved':
            return portal('partner', 'services', { table: 'service', match: { id, owner_id: userId } });
        case 'request':
            return portal('partner', 'requests', { table: 'customer_request', match: { id } }); // row rules decide
        case 'offer':
            return portal('customer', 'requests', { table: 'customer_request', match: { id, customer_id: userId } });
        case 'offer_accepted':
        case 'offer_declined':
            return portal('partner', 'requests', { table: 'request_offer', match: { request_id: id, partner_id: userId } });
        default:
            return null;
    }
}
