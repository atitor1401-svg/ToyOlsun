// Server data of the public catalogue: services, their videos and the review
// previews on the cards. Shared by every screen; see lib/resource.ts.
import { supabase } from './supabase';
import { SERVICE_COLUMNS } from './serviceColumns';
import { createResource, type Resource } from './resource';
import type { ServiceItem } from '@/app/(tabs)/index';

export type CatalogVideo = { id: string; poster?: string };
export type Catalog = { services: ServiceItem[]; videos: Record<number, CatalogVideo[]> };
export type ReviewSummary = { count: number; latestAuthor: string; latestComment: string; latestLikes: number };

const TIMEOUT_MS = 8000;
const STALE_MS = 60_000;

// A request that gets no answer is cancelled, so the screen can say so and retry.
async function timed<T>(run: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try { return await run(controller.signal); } finally { clearTimeout(timer); }
}

function groupVideos(rows: any[]): Record<number, CatalogVideo[]> {
    const videos: Record<number, CatalogVideo[]> = {};
    for (const v of rows) {
        const id = Number(v.service_id);
        (videos[id] = videos[id] || []).push({ id: v.id, poster: v.thumbnail_url || undefined });
    }
    return videos;
}

const videoQuery = (signal: AbortSignal) =>
    supabase.from('service_video').select('id,service_id,thumbnail_url').eq('status', 'ready')
        .order('created_at', { ascending: true }).abortSignal(signal);

export const catalogResource: Resource<Catalog> = createResource<Catalog>(async (): Promise<Catalog> => {
    const [services, videos] = await timed(signal => Promise.all([
        supabase.from('service').select(SERVICE_COLUMNS).eq('status', 'approved').abortSignal(signal),
        videoQuery(signal),
    ]));
    if (services.error) throw services.error;
    if (videos.error) console.warn('Videos not loaded:', videos.error.message);
    return {
        services: (services.data || []) as unknown as ServiceItem[],
        videos: videos.error ? catalogResource.get().data?.videos ?? {} : groupVideos(videos.data || []),
    };
}, STALE_MS);

const newestDetail = new Map<string, number>();

/** Fresh data of one service (opened "details"): only this entry changes. */
export async function refreshService(id: string | number): Promise<void> {
    const key = String(id);
    const mine = (newestDetail.get(key) ?? 0) + 1;
    newestDetail.set(key, mine);
    try {
        const [service, videos] = await timed(signal => Promise.all([
            supabase.from('service').select(SERVICE_COLUMNS).eq('id', Number(id)).abortSignal(signal).maybeSingle(),
            videoQuery(signal).eq('service_id', Number(id)),
        ]));
        if (newestDetail.get(key) !== mine) return; // a newer request answers
        if (service.error) throw service.error;
        catalogResource.patch(catalog => ({
            services: service.data
                ? catalog.services.map(s => (String(s.id) === key ? (service.data as unknown as ServiceItem) : s))
                : catalog.services,
            videos: videos.error ? catalog.videos : { ...catalog.videos, [Number(id)]: groupVideos(videos.data || [])[Number(id)] ?? [] },
        }));
    } catch (e) {
        console.warn('Service not refreshed:', e);
    }
}

// Until the review_summaries() function is in the database: read the reviews
// and count here, as before.
async function summariesFromRows(signal: AbortSignal): Promise<Record<string, ReviewSummary>> {
    const { data: rows, error } = await supabase.from('customer_reviews')
        .select('id, service_id, customer_name, comment, created_at')
        .order('created_at', { ascending: false }).abortSignal(signal);
    if (error) throw error;
    const latest = new Map<string, any>();
    const count = new Map<string, number>();
    for (const r of rows || []) {
        const key = String(r.service_id);
        count.set(key, (count.get(key) || 0) + 1);
        if (!latest.has(key)) latest.set(key, r);
    }
    if (!latest.size) return {};
    const likes = await supabase.from('review_likes').select('review_id')
        .in('review_id', [...latest.values()].map(r => r.id)).abortSignal(signal);
    if (likes.error) throw likes.error;
    const likeCount = new Map<string, number>();
    for (const l of likes.data || []) likeCount.set(l.review_id, (likeCount.get(l.review_id) || 0) + 1);
    return Object.fromEntries([...latest].map(([key, r]) => [key, {
        count: count.get(key) || 0, latestAuthor: r.customer_name, latestComment: r.comment, latestLikes: likeCount.get(r.id) || 0,
    }]));
}

export const reviewsResource = createResource<Record<string, ReviewSummary>>(() => timed(async signal => {
    const { data, error } = await supabase.rpc('review_summaries').abortSignal(signal);
    if (error) {
        if (error.code === 'PGRST202') return summariesFromRows(signal); // function not installed yet
        throw error;
    }
    return Object.fromEntries(((data as any[]) || []).map(r => [String(r.service_id), {
        count: Number(r.review_count), latestAuthor: r.latest_author, latestComment: r.latest_comment, latestLikes: Number(r.latest_likes),
    }]));
}), STALE_MS);
