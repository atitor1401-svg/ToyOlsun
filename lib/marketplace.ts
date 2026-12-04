// Marketplace data layer: customer package requests are delivered as personal
// envelopes to matching partners, who agree, name their price or decline; plus
// partner-defined packages shown on a service. Everything that changes a
// request or an offer goes through database functions.
import { AppState } from 'react-native';
import { supabase } from './supabase';
import type { OfferStatus, PartnerAction, Response } from './requestModel';

export type RequestItemInput = { category: string; max_price: number };
export type CustomerRequest = { id: number; customer_id: string; customer_name: string | null; event_date: string | null; note: string | null; status: string; created_at: string };
export type RequestItem = { id: number; request_id: number; category: string; max_price: number; recipients_count?: number };
export type Offer = { id: number; item_id: number; request_id: number; service_id: number; partner_id: string; price: number; message: string | null; status: string; created_at: string; response?: Response };
export type ServiceBrief = { id: number; title: string; img: string | null; category: string; rating: string | null; address: string | null; phone: string | null };
export type OfferWithService = Offer & { service?: ServiceBrief };
export type ServicePackage = { id: number; service_id: number; title: string; price: number; description: string | null; sort_order: number };

// ------------------------- Customer side -------------------------

/** Creates the request, its lines and the envelopes in one database
 *  transaction. Sending the same key again returns the first request. */
export async function createRequest(input: { event_date?: string | null; note?: string | null; items: RequestItemInput[]; idempotencyKey: string }): Promise<{ requestId: number; recipients: number }> {
  if (!input.items.length) throw new Error('no_items');
  const { data, error } = await supabase.rpc('create_request', {
    p_event_date: input.event_date ?? null,
    p_note: input.note ?? null,
    p_items: input.items.map((i) => ({ category: i.category, max_price: Math.round(i.max_price) })),
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) throw error;
  return { requestId: Number((data as any).request_id), recipients: Number((data as any).recipients_count) };
}

export type MyRequest = CustomerRequest & { items: RequestItem[]; offers: OfferWithService[] };

/** The signed-in customer's requests, newest first, with their lines and the
 *  answers of partners (only those who agreed or named a price). */
export async function getMyRequests(): Promise<MyRequest[]> {
  const { data: { session } } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) return [];
  const { data: reqs, error } = await supabase.from('customer_request').select('*').eq('customer_id', userId).order('created_at', { ascending: false });
  if (error) throw error;
  if (!reqs?.length) return [];
  const ids = (reqs as any[]).map((r) => r.id);
  const [items, offers] = await Promise.all([
    supabase.from('customer_request_item').select('*').in('request_id', ids),
    supabase.rpc('get_my_request_offers', { p_request_id: null }),
  ]);
  if (items.error) throw items.error;
  if (offers.error) throw offers.error;
  const answers: OfferWithService[] = ((offers.data as any[]) || []).map((o) => ({
    id: o.offer_id, item_id: o.item_id, request_id: o.request_id, service_id: o.service_id, partner_id: o.partner_id,
    price: o.price, message: o.message, status: o.offer_status, response: o.response, created_at: o.created_at,
    service: { id: o.service_id, title: o.title, img: o.img, category: o.category, rating: o.rating, address: o.address, phone: o.phone },
  }));
  return (reqs as any[]).map((r) => ({
    ...r,
    items: ((items.data as any[]) || []).filter((i) => i.request_id === r.id),
    offers: answers.filter((o) => o.request_id === r.id),
  }));
}

/** Accepts one offer on a line and declines the others, in one transaction. */
export async function acceptOffer(offer: Offer): Promise<void> {
  const { error } = await supabase.rpc('accept_offer', { p_offer_id: offer.id });
  if (error) throw error;
}

export async function closeRequest(id: number): Promise<void> {
  const { error } = await supabase.from('customer_request').update({ status: 'closed' }).eq('id', id);
  if (error) throw error;
}

export async function deleteRequest(id: number): Promise<void> {
  const { error } = await supabase.from('customer_request').delete().eq('id', id);
  if (error) throw error;
}

// Live changes to requests and offers visible to the signed-in user (rows are
// filtered by RLS). Also refreshes after coming back to the app and after the
// connection is restored. Each subscription gets its own channel name.
let requestChannelSeq = 0;
export function subscribeToRequests(onChange: () => void): () => void {
  let joined = false;
  const channel = supabase
    .channel(`requests:${++requestChannelSeq}:${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'request_recipient' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'request_offer' }, () => onChange())
    .subscribe((status) => {
      if (status !== 'SUBSCRIBED') return;
      if (joined) onChange(); // re-joined: something may have been missed
      joined = true;
    });
  const appState = AppState.addEventListener('change', (state) => { if (state === 'active') onChange(); });
  return () => { appState.remove(); supabase.removeChannel(channel); };
}

// ------------------------- Partner side -------------------------

/** One envelope addressed to this partner. `id` is the envelope id. */
export type PartnerRequestItem = RequestItem & {
  request: Pick<CustomerRequest, 'id' | 'customer_name' | 'event_date' | 'note' | 'created_at'>;
  myService: { id: number; title: string };
  response: Response;
  myOffer?: { id: number; price: number; message: string | null; status: OfferStatus };
};

/** Requests sent to the signed-in partner, newest first. */
export async function getPartnerRequestItems(): Promise<PartnerRequestItem[]> {
  const { data, error } = await supabase.rpc('get_partner_requests');
  if (error) throw error;
  return ((data as any[]) || []).map((r) => ({
    id: r.recipient_id, request_id: r.request_id, category: r.category, max_price: r.client_price,
    request: { id: r.request_id, customer_name: r.customer_name, event_date: r.event_date, note: r.note, created_at: r.created_at },
    myService: { id: r.service_id, title: r.service_title },
    response: r.response,
    myOffer: r.offer_id ? { id: r.offer_id, price: r.offer_price, message: r.offer_message, status: r.offer_status } : undefined,
  }));
}

/** Agree to the customer's price, name an own price, decline or withdraw. */
export async function answerRequest(recipientId: number, action: PartnerAction, price?: number, message?: string): Promise<void> {
  const { error } = await supabase.rpc('respond_to_recipient', {
    p_recipient_id: recipientId, p_action: action,
    p_price: price === undefined ? null : Math.round(price), p_message: message ?? null,
  });
  if (error) throw error;
}

// ------------------------- Partner packages (A) -------------------------

export async function getServicePackages(serviceId: number): Promise<ServicePackage[]> {
  const { data } = await supabase.from('service_package').select('*').eq('service_id', serviceId).order('sort_order', { ascending: true }).order('price', { ascending: true });
  return (data as any) || [];
}

export async function savePackage(pkg: { id?: number; service_id: number; title: string; price: number; description?: string | null; sort_order?: number }): Promise<void> {
  if (pkg.id) {
    const { error } = await supabase.from('service_package').update({ title: pkg.title, price: Math.round(pkg.price), description: pkg.description ?? null, sort_order: pkg.sort_order ?? 0 }).eq('id', pkg.id);
    if (error) throw error;
  } else {
    const { error } = await supabase.from('service_package').insert({ service_id: pkg.service_id, title: pkg.title, price: Math.round(pkg.price), description: pkg.description ?? null, sort_order: pkg.sort_order ?? 0 });
    if (error) throw error;
  }
}

export async function deletePackage(id: number): Promise<void> {
  await supabase.from('service_package').delete().eq('id', id);
}
