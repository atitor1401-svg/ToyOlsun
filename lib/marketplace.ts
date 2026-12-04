// Marketplace data layer: customer package requests (customers post the
// services they want with a max budget each -> matching partners make offers),
// and partner-defined packages shown on a service. All access is governed by
// RLS; this module only shapes the queries.
import { supabase } from './supabase';

export type RequestItemInput = { category: string; max_price: number };
export type CustomerRequest = { id: number; customer_id: string; customer_name: string | null; event_date: string | null; note: string | null; status: string; created_at: string };
export type RequestItem = { id: number; request_id: number; category: string; max_price: number };
export type Offer = { id: number; item_id: number; request_id: number; service_id: number; partner_id: string; price: number; message: string | null; status: string; created_at: string };
export type ServiceBrief = { id: number; title: string; img: string | null; category: string; rating: string | null; address: string | null; phone: string | null };
export type OfferWithService = Offer & { service?: ServiceBrief };
export type ServicePackage = { id: number; service_id: number; title: string; price: number; description: string | null; sort_order: number };

// ------------------------- Customer side -------------------------

/** Create a package request with one line (category + max price) per service wanted. */
export async function createRequest(input: { event_date?: string | null; note?: string | null; items: RequestItemInput[] }): Promise<number> {
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user ?? null;
  if (!user) throw new Error('not_authenticated');
  if (!input.items.length) throw new Error('no_items');
  const { data: prof } = await supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle();
  const { data, error } = await supabase
    .from('customer_request')
    .insert({ customer_id: user.id, customer_name: (prof as any)?.full_name ?? null, event_date: input.event_date ?? null, note: input.note ?? null })
    .select('id')
    .single();
  if (error || !data) throw error || new Error('insert_failed');
  const reqId = data.id as number;
  const rows = input.items.map((i) => ({ request_id: reqId, category: i.category, max_price: Math.round(i.max_price) }));
  const { error: e2 } = await supabase.from('customer_request_item').insert(rows);
  if (e2) throw e2;
  // Notify matching partners by push (fire-and-forget; never blocks the request).
  const cats = Array.from(new Set(input.items.map((i) => i.category)));
  supabase.functions.invoke('notify-request', { body: { categories: cats, request_id: reqId } })
    .then(({ error }) => { if (error) console.warn('Partners were not notified:', error.message); })
    .catch((e) => console.warn('Partners were not notified:', e));
  return reqId;
}

export type MyRequest = CustomerRequest & { items: RequestItem[]; offers: OfferWithService[] };

/** The signed-in customer's requests, newest first, with their items and any
 *  offers — each offer enriched with the partner's service (who responded). */
export async function getMyRequests(): Promise<MyRequest[]> {
  const { data: reqs } = await supabase.from('customer_request').select('*').order('created_at', { ascending: false });
  if (!reqs?.length) return [];
  const ids = (reqs as any[]).map((r) => r.id);
  const [{ data: items }, { data: offers }] = await Promise.all([
    supabase.from('customer_request_item').select('*').in('request_id', ids),
    supabase.from('request_offer').select('*').in('request_id', ids),
  ]);
  const offersArr = (offers as any[]) || [];
  const svcIds = Array.from(new Set(offersArr.map((o) => o.service_id)));
  const svcMap = new Map<number, ServiceBrief>();
  if (svcIds.length) {
    const { data: svcs } = await supabase.from('service').select('id,title,img,category,rating,address,phone').in('id', svcIds);
    ((svcs as any[]) || []).forEach((s) => svcMap.set(s.id, s));
  }
  return (reqs as any[]).map((r) => ({
    ...r,
    items: ((items as any[]) || []).filter((i) => i.request_id === r.id),
    offers: offersArr.filter((o) => o.request_id === r.id).map((o) => ({ ...o, service: svcMap.get(o.service_id) })),
  }));
}

/** Customer accepts one offer on an item; the other offers on that item are declined. */
export async function acceptOffer(offer: Offer): Promise<void> {
  await supabase.from('request_offer').update({ status: 'accepted' }).eq('id', offer.id);
  await supabase.from('request_offer').update({ status: 'declined' }).eq('item_id', offer.item_id).neq('id', offer.id);
}

export async function closeRequest(id: number): Promise<void> {
  await supabase.from('customer_request').update({ status: 'closed' }).eq('id', id);
}

export async function deleteRequest(id: number): Promise<void> {
  await supabase.from('customer_request').delete().eq('id', id);
}

// Live changes to requests and offers visible to the signed-in user (rows are
// filtered by RLS). Each subscription gets its own channel name.
let requestChannelSeq = 0;
export function subscribeToRequests(onChange: () => void): () => void {
  const channel = supabase
    .channel(`requests:${++requestChannelSeq}:${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'request_offer' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_request_item' }, () => onChange())
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}

// ------------------------- Partner side -------------------------

export type PartnerRequestItem = RequestItem & {
  request: CustomerRequest;
  myService?: { id: number; title: string };   // the partner's service in this category
  myOffer?: Offer;                              // the partner's existing offer, if any
};

/** Open request lines that match one of the partner's approved service categories. */
export async function getPartnerRequestItems(): Promise<PartnerRequestItem[]> {
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user ?? null;
  if (!user) return [];
  const { data: svcs } = await supabase.from('service').select('id,category,title').eq('owner_id', user.id).eq('status', 'approved');
  if (!svcs?.length) return [];
  const byCat = new Map<string, { id: number; title: string }>();
  (svcs as any[]).forEach((s) => { if (!byCat.has(s.category)) byCat.set(s.category, { id: s.id, title: s.title }); });
  const cats = Array.from(byCat.keys());
  const { data: items } = await supabase.from('customer_request_item').select('*').in('category', cats);
  if (!items?.length) return [];
  const reqIds = Array.from(new Set((items as any[]).map((i) => i.request_id)));
  const [{ data: reqs }, { data: myOffers }] = await Promise.all([
    supabase.from('customer_request').select('*').in('id', reqIds).eq('status', 'open'),
    supabase.from('request_offer').select('*').eq('partner_id', user.id),
  ]);
  const reqMap = new Map<number, CustomerRequest>(((reqs as any[]) || []).map((r) => [r.id, r]));
  const out: PartnerRequestItem[] = [];
  (items as any[]).forEach((i) => {
    const request = reqMap.get(i.request_id);
    if (!request) return; // request not open / not visible
    out.push({
      ...i,
      request,
      myService: byCat.get(i.category),
      myOffer: ((myOffers as any[]) || []).find((o) => o.item_id === i.id),
    });
  });
  // newest requests first
  out.sort((a, b) => (a.request.created_at < b.request.created_at ? 1 : -1));
  return out;
}

/** Partner makes (or updates) an offer on a request line using one of their services. */
export async function makeOffer(input: { item_id: number; request_id: number; service_id: number; price: number; message?: string }): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user ?? null;
  if (!user) throw new Error('not_authenticated');
  const existing = await supabase.from('request_offer').select('id').eq('item_id', input.item_id).eq('partner_id', user.id).maybeSingle();
  if (existing.data?.id) {
    const { error } = await supabase.from('request_offer')
      .update({ price: Math.round(input.price), message: input.message ?? null, service_id: input.service_id, status: 'offered' })
      .eq('id', existing.data.id);
    if (error) throw error;
  } else {
    const { error } = await supabase.from('request_offer').insert({
      item_id: input.item_id, request_id: input.request_id, service_id: input.service_id,
      partner_id: user.id, price: Math.round(input.price), message: input.message ?? null,
    });
    if (error) throw error;
  }
}

export async function withdrawOffer(id: number): Promise<void> {
  await supabase.from('request_offer').delete().eq('id', id);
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
