// Mənim Toyum — PROTOTYPE model. Data lives only in memory / on the phone (no database yet).
export type Lang = 'az' | 'ru' | 'en';
export type Side = 'groom' | 'bride' | 'common';
export type Status = 'invited' | 'pending' | 'confirmed' | 'declined' | 'arrived';
export const STATUSES: Status[] = ['invited', 'pending', 'confirmed', 'declined', 'arrived'];
export const SIDES: Side[] = ['groom', 'bride', 'common'];

export interface Guest {
    id: string;
    name: string;
    side: Side;
    status: Status;
    plus: number;
    tableId?: string; // one guest = at most one seat (tableId + seat together)
    seat?: number;
    token?: string; // personal invite link code (comes from the server)
}
export interface TableT {
    id: string;
    name: string;
    shape: 'round' | 'rect';
    seats: number;
    x: number;
    y: number;
    rot?: 0 | 90; // long tables: 0 = across the hall, 90 = along it
}
export type DecorKind = 'stage' | 'dance' | 'entrance' | 'dj';
export interface DecorItem { id: string; kind: DecorKind; x: number; y: number; rot: 0 | 90 }
export type HallSize = 'S' | 'M' | 'L';
export const HALL: Record<HallSize, { w: number; h: number }> = { S: { w: 620, h: 800 }, M: { w: 780, h: 1000 }, L: { w: 960, h: 1240 } };
export const DECOR_SIZE: Record<DecorKind, { w: number; h: number }> = {
    stage: { w: 260, h: 70 }, dance: { w: 190, h: 170 }, entrance: { w: 96, h: 30 }, dj: { w: 90, h: 56 },
};
export interface ProgramItem { id: string; time: string; title: string }
export type VendorRole = 'singer' | 'tamada' | 'dj' | 'photo' | 'video' | 'decor';
export const VENDOR_ROLES: VendorRole[] = ['singer', 'tamada', 'dj', 'photo', 'video', 'decor'];
export interface Vendor { role: VendorRole; name: string }
export interface Wedding {
    groom: string; bride: string; date: string; venue: string; address: string;
    slug: string; publicOn: boolean; showProgram: boolean; showVenue: boolean;
}
export interface StudioData {
    wedding: Wedding; guests: Guest[]; tables: TableT[]; program: ProgramItem[]; vendors: Vendor[];
    decor: DecorItem[]; hall: HallSize;
}

/** Random UUID v4 (ids only — never used as a secret). */
export function newId(): string {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
}

export const STORE_KEY = 'toyolsun.studio.proto.v3';

const FIRST = ['Elnur', 'Aysel', 'Rəşad', 'Günel', 'Tural', 'Nigar', 'Kamran', 'Leyla', 'Orxan', 'Səbinə', 'Vüsal', 'Fidan',
    'Samir', 'Ülviyyə', 'Emin', 'Aynur', 'Ramin', 'Könül', 'Murad', 'Zeynəb', 'Cavid', 'Nərmin', 'Anar', 'Sevinc'];
const LAST = ['Məmmədov', 'Əliyeva', 'Həsənov', 'Quliyeva', 'İsmayılov', 'Hüseynova'];

export function sampleData(): StudioData {
    const d = new Date(); d.setDate(d.getDate() + 45);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const guests: Guest[] = FIRST.map((f, i) => ({
        id: `g${i}`, name: `${f} ${LAST[i % LAST.length]}`,
        side: SIDES[i % 3], status: STATUSES[i % 5], plus: i % 4 === 0 ? 1 : 0,
    }));
    const tables: TableT[] = [
        { id: 't1', name: '1', shape: 'round', seats: 8, x: 50, y: 130 },
        { id: 't2', name: '2', shape: 'round', seats: 8, x: 610, y: 130 },
        { id: 't3', name: '3', shape: 'round', seats: 8, x: 50, y: 320 },
        { id: 't4', name: '4', shape: 'round', seats: 8, x: 610, y: 320 },
        { id: 't5', name: '5', shape: 'round', seats: 8, x: 50, y: 510 },
        { id: 't6', name: '6', shape: 'round', seats: 8, x: 610, y: 510 },
        { id: 't7', name: '7', shape: 'round', seats: 8, x: 230, y: 560 },
        { id: 't8', name: '8', shape: 'round', seats: 8, x: 430, y: 560 },
        { id: 't9', name: 'Bəy-gəlin', shape: 'rect', seats: 6, x: 338, y: 330, rot: 0 },
    ];
    guests[0].tableId = 't1'; guests[0].seat = 0;
    guests[1].tableId = 't1'; guests[1].seat = 1;
    guests[2].tableId = 't2'; guests[2].seat = 0;
    return {
        wedding: {
            groom: 'İbrahim', bride: 'Aysel', date: iso, venue: 'Blue Event Hall', address: 'Bakı, Nərimanov r.',
            slug: 'ibrahim-aysel', publicOn: true, showProgram: true, showVenue: true,
        },
        guests, tables,
        program: [
            { id: 'p1', time: '18:00', title: 'Qonaqların qarşılanması' },
            { id: 'p2', time: '19:00', title: 'Gəlin-bəy girişi' },
            { id: 'p3', time: '19:30', title: 'Müğənni çıxışı' },
            { id: 'p4', time: '21:00', title: 'Rəqslər' },
        ],
        vendors: VENDOR_ROLES.map(role => ({ role, name: '' })),
        hall: 'M',
        decor: [
            { id: 'd1', kind: 'stage', x: 260, y: 14, rot: 0 },
            { id: 'd2', kind: 'dance', x: 295, y: 120, rot: 0 },
            { id: 'd3', kind: 'dj', x: 640, y: 20, rot: 0 },
            { id: 'd4', kind: 'entrance', x: 342, y: 960, rot: 0 },
        ],
    };
}

export function daysUntil(iso: string): number | null {
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d) return null;
    const t = new Date(y, m - 1, d); const n = new Date(); n.setHours(0, 0, 0, 0);
    return Math.round((t.getTime() - n.getTime()) / 86_400_000);
}
