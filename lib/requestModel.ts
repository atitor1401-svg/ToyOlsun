// Pure rules of package requests (no React, no Supabase), unit-tested.

export type Response = 'pending' | 'accepted' | 'counter_offer' | 'rejected';
export type OfferStatus = 'offered' | 'accepted' | 'declined' | 'withdrawn';

export type PartnerAction = 'accept' | 'counter' | 'reject' | 'withdraw';

/** What a partner may do with an envelope (the database enforces the same). */
export function partnerActions(response: Response, offerStatus: OfferStatus | null): PartnerAction[] {
    if (response === 'pending') return ['accept', 'counter', 'reject'];
    if (offerStatus !== 'offered') return []; // the customer has decided
    if (response === 'counter_offer') return ['counter', 'withdraw'];
    if (response === 'accepted') return ['withdraw'];
    return [];
}

/** Random UUID v4; only has to be unique per customer, not secret. */
export function newKey(random: () => number = Math.random): string {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.floor(random() * 16);
        return (c === 'x' ? r : (r % 4) + 8).toString(16);
    });
}

export interface SendKey { key: string; payload: string }

/** Re-sending the same form reuses the key (no duplicate request); a changed form gets a new one. */
export function keyFor(previous: SendKey | null, payload: unknown, random?: () => number): SendKey {
    const text = JSON.stringify(payload);
    return previous && previous.payload === text ? previous : { key: newKey(random), payload: text };
}
