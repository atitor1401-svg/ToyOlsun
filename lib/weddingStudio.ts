// Mənim Toyum — cloud sync with Supabase (tables created by migration 20261208100000_wedding_studio).
// Cost-lean: one load (4 small selects), then only the rows that really changed are written,
// batched ~1.2 s after the last edit. No Realtime, no Edge Functions.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import {
    VENDOR_ROLES, sampleData,
    type DecorItem, type Guest, type HallSize, type ProgramItem, type StudioData, type TableT, type Vendor,
} from '@/components/wedding/model';

export const SITE = 'https://toyolsun.world/toy/';
export const publicLink = (slug: string) => `${SITE}#w=${slug}`;
export const inviteLink = (token: string) => `${SITE}#i=${token}`;

/** Is the module switched on for everyone (server switch; works without signing in)? */
export async function studioOpen(): Promise<boolean> {
    const { data, error } = await supabase.rpc('wedding_studio_open');
    return !error && data === true;
}

/** Is the module open for this signed-in account (beta list on the server)? */
export async function studioAccess(): Promise<boolean> {
    const { data, error } = await supabase.rpc('wedding_studio_access');
    return !error && data === true;
}

/* ───────── row mapping ───────── */

type Row = Record<string, unknown>;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const weddingRow = (d: StudioData): Row => ({
    groom: d.wedding.groom.trim().slice(0, 60),
    bride: d.wedding.bride.trim().slice(0, 60),
    wedding_date: /^\d{4}-\d{2}-\d{2}$/.test(d.wedding.date) ? d.wedding.date : null,
    venue: d.wedding.venue.trim().slice(0, 120),
    address: d.wedding.address.trim().slice(0, 200),
    public_on: d.wedding.publicOn,
    show_program: d.wedding.showProgram,
    show_venue: d.wedding.showVenue,
    hall_size: d.hall,
    hall_items: d.decor,
    vendors: d.vendors,
});
const tableRow = (wid: string, t: TableT): Row => ({
    id: t.id, wedding_id: wid, name: t.name.slice(0, 16), shape: t.shape, seats: t.seats,
    x: Math.round(t.x * 10) / 10, y: Math.round(t.y * 10) / 10, rot: t.rot ?? 0,
});
const guestRow = (wid: string, g: Guest): Row => ({
    id: g.id, wedding_id: wid, name: g.name.slice(0, 80), side: g.side, status: g.status, plus: g.plus,
    table_id: g.tableId ?? null, seat: g.tableId != null && g.seat != null ? g.seat : null,
});
const programRow = (wid: string, p: ProgramItem, i: number): Row => ({
    id: p.id, wedding_id: wid, at_time: p.time, title: p.title.slice(0, 80), position: i,
});

/* ───────── load / create ───────── */

export interface CloudWedding { weddingId: string; data: StudioData }

const translit = (s: string) =>
    s.toLowerCase()
        .replace(/ə/g, 'e').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ğ/g, 'g').replace(/ş/g, 'sh').replace(/ç/g, 'ch')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20);
const randomTail = () => Math.random().toString(36).slice(2, 8);

function fromRows(w: Row, tables: Row[], guests: Row[], program: Row[]): StudioData {
    const vendors = Array.isArray(w.vendors) && (w.vendors as Vendor[]).length
        ? (w.vendors as Vendor[])
        : VENDOR_ROLES.map(role => ({ role, name: '' }));
    return {
        wedding: {
            groom: String(w.groom ?? ''), bride: String(w.bride ?? ''), date: String(w.wedding_date ?? ''),
            venue: String(w.venue ?? ''), address: String(w.address ?? ''), slug: String(w.slug ?? ''),
            publicOn: !!w.public_on, showProgram: !!w.show_program, showVenue: !!w.show_venue,
        },
        hall: (w.hall_size as HallSize) ?? 'M',
        decor: Array.isArray(w.hall_items) ? (w.hall_items as DecorItem[]) : [],
        vendors,
        tables: tables.map(r => ({
            id: String(r.id), name: String(r.name), shape: r.shape as TableT['shape'], seats: Number(r.seats),
            x: Number(r.x), y: Number(r.y), rot: (Number(r.rot) === 90 ? 90 : 0) as 0 | 90,
        })),
        guests: guests.map(r => ({
            id: String(r.id), name: String(r.name), side: r.side as Guest['side'], status: r.status as Guest['status'],
            plus: Number(r.plus),
            tableId: r.table_id ? String(r.table_id) : undefined,
            seat: r.seat != null ? Number(r.seat) : undefined,
            token: r.invite_token ? String(r.invite_token) : undefined,
        })),
        program: program.map(r => ({ id: String(r.id), time: String(r.at_time), title: String(r.title) })),
    };
}

/** Loads the user's wedding, or creates an empty one on first use. */
export async function loadOrCreateWedding(userId: string): Promise<CloudWedding> {
    let { data: w, error } = await supabase
        .from('weddings').select('*').order('created_at', { ascending: true }).limit(1).maybeSingle();
    if (error) throw error;
    if (!w) {
        const fresh = sampleData();
        const ins = await supabase.from('weddings').insert({
            owner_id: userId, slug: `toy-${randomTail()}${randomTail()}`,
            hall_size: 'M', hall_items: fresh.decor, vendors: fresh.vendors,
        }).select('*').single();
        if (ins.error) throw ins.error;
        w = ins.data;
    }
    const wid = String(w.id);
    const [tb, gs, pr] = await Promise.all([
        supabase.from('wedding_tables').select('id,name,shape,seats,x,y,rot').eq('wedding_id', wid),
        supabase.from('wedding_guests').select('id,name,side,status,plus,table_id,seat,invite_token').eq('wedding_id', wid).order('created_at'),
        supabase.from('wedding_program').select('id,at_time,title,position').eq('wedding_id', wid).order('position'),
    ]);
    const err = tb.error || gs.error || pr.error;
    if (err) throw err;
    return { weddingId: wid, data: fromRows(w, tb.data ?? [], gs.data ?? [], pr.data ?? []) };
}

/** Readable slug from the couple's names, e.g. "ibrahim-aysel-k3x9q2" (set once, when names exist). */
export async function claimSlug(weddingId: string, groom: string, bride: string): Promise<string | null> {
    const base = [translit(groom), translit(bride)].filter(Boolean).join('-');
    if (base.length < 3) return null;
    for (let i = 0; i < 3; i++) {
        const slug = `${base}-${randomTail()}`;
        const { error } = await supabase.from('weddings').update({ slug }).eq('id', weddingId);
        if (!error) return slug;
        if (error.code !== '23505') return null; // only retry on "already taken"
    }
    return null;
}

/* ───────── incremental sync ───────── */

type Snapshot = { wedding: string; tables: Map<string, string>; guests: Map<string, string>; program: Map<string, string> };

function snapshot(wid: string, d: StudioData): Snapshot {
    return {
        wedding: JSON.stringify(weddingRow(d)),
        tables: new Map(d.tables.map(t => [t.id, JSON.stringify(tableRow(wid, t))])),
        guests: new Map(d.guests.map(g => [g.id, JSON.stringify(guestRow(wid, g))])),
        program: new Map(d.program.filter(p => TIME_RE.test(p.time) && p.title.trim())
            .map((p, i) => [p.id, JSON.stringify(programRow(wid, p, i))])),
    };
}
const changed = (now: Map<string, string>, before: Map<string, string>) =>
    [...now.entries()].filter(([id, v]) => before.get(id) !== v).map(([, v]) => JSON.parse(v) as Row);
const removed = (now: Map<string, string>, before: Map<string, string>) =>
    [...before.keys()].filter(id => !now.has(id));

export interface SyncResult { ok: boolean; tokens?: Record<string, string>; error?: string }

/**
 * Creates a syncer that remembers what the server already has and writes only differences.
 * Calls are serialized: while one push runs, the newest state waits and goes next.
 */
export function createSyncer(weddingId: string, initial: StudioData) {
    let last = snapshot(weddingId, initial);
    let running: Promise<SyncResult> | null = null;
    let queued: StudioData | null = null;

    async function pushOnce(d: StudioData): Promise<SyncResult> {
        const next = snapshot(weddingId, d);
        const tokens: Record<string, string> = {};
        const fail = (e: { message?: string } | null) => ({ ok: false, error: e?.message ?? 'sync failed' });

        // 1. guests that were deleted
        const delGuests = removed(next.guests, last.guests);
        if (delGuests.length) {
            const r = await supabase.from('wedding_guests').delete().in('id', delGuests);
            if (r.error) return fail(r.error);
        }
        // 2. free the old chairs of guests who moved (so two guests never hold one chair mid-update)
        const movedIds = [...next.guests.keys()].filter(id => {
            const before = last.guests.get(id);
            if (!before) return false;
            const a = JSON.parse(before) as Row, b = JSON.parse(next.guests.get(id)!) as Row;
            return a.table_id != null && (a.table_id !== b.table_id || a.seat !== b.seat);
        });
        if (movedIds.length) {
            const r = await supabase.from('wedding_guests').update({ table_id: null, seat: null }).in('id', movedIds);
            if (r.error) return fail(r.error);
        }
        // 3. new / changed tables
        const upTables = changed(next.tables, last.tables);
        if (upTables.length) {
            const r = await supabase.from('wedding_tables').upsert(upTables);
            if (r.error) return fail(r.error);
        }
        // 4. new / changed guests (new ones get their invite link code back)
        const upGuests = changed(next.guests, last.guests);
        if (upGuests.length || movedIds.length) {
            const ids = new Set(upGuests.map(g => g.id));
            const rows = [...upGuests, ...movedIds.filter(id => !ids.has(id)).map(id => JSON.parse(next.guests.get(id)!) as Row)];
            const r = await supabase.from('wedding_guests').upsert(rows).select('id,invite_token');
            if (r.error) return fail(r.error);
            for (const x of r.data ?? []) tokens[String(x.id)] = String(x.invite_token);
        }
        // 5. deleted tables (their guests were already unseated)
        const delTables = removed(next.tables, last.tables);
        if (delTables.length) {
            const r = await supabase.from('wedding_tables').delete().in('id', delTables);
            if (r.error) return fail(r.error);
        }
        // 6. program
        const delProgram = removed(next.program, last.program);
        if (delProgram.length) {
            const r = await supabase.from('wedding_program').delete().in('id', delProgram);
            if (r.error) return fail(r.error);
        }
        const upProgram = changed(next.program, last.program);
        if (upProgram.length) {
            const r = await supabase.from('wedding_program').upsert(upProgram);
            if (r.error) return fail(r.error);
        }
        // 7. wedding details, hall elements, vendors
        if (next.wedding !== last.wedding) {
            const r = await supabase.from('weddings').update(JSON.parse(next.wedding)).eq('id', weddingId);
            if (r.error) return fail(r.error);
        }
        last = next;
        return { ok: true, tokens };
    }

    async function push(d: StudioData): Promise<SyncResult> {
        if (running) { queued = d; return running; }
        running = (async () => {
            let res = await pushOnce(d);
            while (res.ok && queued) { const q = queued; queued = null; res = await pushOnce(q); }
            queued = null;
            return res;
        })();
        try { return await running; } finally { running = null; }
    }
    return { push, weddingId };
}

/* ───────── offline safety: unsent changes survive an app restart ───────── */

const cacheKey = (uid: string) => `toyolsun.studio.cloud.${uid}`;
export async function saveLocalCopy(uid: string, weddingId: string, data: StudioData, dirty: boolean) {
    try { await AsyncStorage.setItem(cacheKey(uid), JSON.stringify({ weddingId, data, dirty })); } catch { /* ignore */ }
}
export async function readLocalCopy(uid: string): Promise<{ weddingId: string; data: StudioData; dirty: boolean } | null> {
    try { const raw = await AsyncStorage.getItem(cacheKey(uid)); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
