// Mənim Toyum — banquet hall planner (PROTOTYPE).
// The hall is a real plan of fixed size (S / M / L). Gestures are native
// (react-native-gesture-handler + reanimated, both already in the app):
//   • one finger on a table or element → move it (right up to the walls)
//   • one finger on the empty floor      → move the view
//   • two fingers                        → zoom around the fingers
// Guests are seated by hand in a large table view (no automatic seating).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures, type PanGesture } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { DECOR_SIZE, HALL, newId, type DecorItem, type DecorKind, type Guest, type HallSize, type TableT } from './model';
import { C, F, SIDE_COLOR, shadow } from './theme';
import { Avatar, GoldButton, Segmented, Sheet, initials, type IconName } from './ui';

export interface SeatState { tables: TableT[]; guests: Guest[]; decor: DecorItem[]; hall: HallSize }

const CH = 24; // chair size (hall units)
const GAP = 4;
const MAX_ZOOM = 2.6;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/* ───────── geometry: tight boxes, so items can touch the walls ───────── */

type Layout = { w: number; h: number; body: { x: number; y: number; w: number; h: number; round: boolean }; chairs: { x: number; y: number }[] };

function tableLayout(t: TableT): Layout {
    if (t.shape === 'round') {
        const bw = 64 + Math.max(0, t.seats - 8) * 5;
        const R = bw / 2 + GAP + CH / 2;
        const c = R + CH / 2;
        const chairs = Array.from({ length: t.seats }, (_, i) => {
            const a = (2 * Math.PI * i) / t.seats - Math.PI / 2;
            return { x: c + R * Math.cos(a) - CH / 2, y: c + R * Math.sin(a) - CH / 2 };
        });
        return { w: 2 * c, h: 2 * c, body: { x: c - bw / 2, y: c - bw / 2, w: bw, h: bw, round: true }, chairs };
    }
    const first = Math.ceil(t.seats / 2);
    const second = t.seats - first;
    const len = Math.max(96, first * (CH + 8) + 8);
    const depth = 50;
    const side = CH + GAP;
    const along = (n: number, k: number) => (len / n) * (k + 0.5) - CH / 2;
    const chairs: { x: number; y: number }[] = [];
    if ((t.rot ?? 0) === 0) {
        for (let k = 0; k < first; k++) chairs.push({ x: along(first, k), y: 0 });
        for (let k = 0; k < second; k++) chairs.push({ x: along(second, k), y: side + depth + GAP });
        return { w: len, h: depth + side * 2, body: { x: 0, y: side, w: len, h: depth, round: false }, chairs };
    }
    for (let k = 0; k < first; k++) chairs.push({ x: 0, y: along(first, k) });
    for (let k = 0; k < second; k++) chairs.push({ x: side + depth + GAP, y: along(second, k) });
    return { w: depth + side * 2, h: len, body: { x: side, y: 0, w: depth, h: len, round: false }, chairs };
}
function decorBox(d: DecorItem) {
    const b = DECOR_SIZE[d.kind];
    return d.rot === 90 ? { w: b.h, h: b.w } : b;
}
const keepInside = (x: number, y: number, w: number, h: number, W: number, H: number) => ({
    x: clamp(x, 0, Math.max(0, W - w)),
    y: clamp(y, 0, Math.max(0, H - h)),
});

/* ───────── one draggable thing on the plan ───────── */

function Draggable({ id, x, y, w, h, hall, zoom, hallPan, onSelect, onMove, children }: {
    id: string; x: number; y: number; w: number; h: number;
    hall: { w: number; h: number }; zoom: SharedValue<number>; hallPan: PanGesture;
    onSelect: (id: string) => void; onMove: (id: string, x: number, y: number) => void;
    children: React.ReactNode;
}) {
    const px = useSharedValue(x);
    const py = useSharedValue(y);
    const lift = useSharedValue(0);
    const start = useRef({ x: 0, y: 0 });
    useEffect(() => { px.value = x; py.value = y; }, [x, y, px, py]);

    const drag = usePanGesture({
        runOnJS: true,
        maxPointers: 1,
        minDistance: 2,
        block: hallPan, // a finger on a table moves the table, never the view
        onBegin: () => onSelect(id),
        onActivate: () => {
            start.current = { x: px.value, y: py.value };
            lift.value = withTiming(1, { duration: 110 });
            Haptics.selectionAsync().catch(() => {});
        },
        onUpdate: e => {
            const z = zoom.value || 1;
            px.value = clamp(start.current.x + e.translationX / z, 0, Math.max(0, hall.w - w));
            py.value = clamp(start.current.y + e.translationY / z, 0, Math.max(0, hall.h - h));
        },
        onDeactivate: () => {
            lift.value = withTiming(0, { duration: 140 });
            onMove(id, px.value, py.value);
        },
    });

    const style = useAnimatedStyle(() => ({
        transform: [{ translateX: px.value }, { translateY: py.value }, { scale: 1 + lift.value * 0.05 }],
        zIndex: lift.value > 0.01 ? 50 : 1,
        opacity: 1 - lift.value * 0.08,
    }));

    return (
        <GestureDetector gesture={drag}>
            <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: w, height: h }, style]}>{children}</Animated.View>
        </GestureDetector>
    );
}

/* ───────── drawings ───────── */

function TableDrawing({ t, lay, seatGuests, selected, scale = 1, onChair, activeChair, chairLabel }: {
    t: TableT; lay: Layout; seatGuests: Record<number, Guest | undefined>; selected?: boolean; scale?: number;
    onChair?: (i: number) => void; activeChair?: number | null; chairLabel?: 'number' | 'initials';
}) {
    const k = scale;
    const used = Object.values(seatGuests).filter(Boolean).length;
    const b = lay.body;
    return (
        <View style={{ width: lay.w * k, height: lay.h * k }}>
            <View
                style={[
                    d.tBody,
                    { left: b.x * k, top: b.y * k, width: b.w * k, height: b.h * k, borderRadius: b.round ? (b.w * k) / 2 : 12 * k },
                    selected && d.tBodySel,
                ]}>
                <View style={[d.tInner, { borderRadius: b.round ? (b.w * k) / 2 : 9 * k, margin: 4 * k }]} />
                <Text style={[d.tName, { fontSize: 20 * k, lineHeight: 22 * k }]} numberOfLines={1} adjustsFontSizeToFit>{t.name}</Text>
                <Text style={[d.tCount, { fontSize: 10 * k }, used === t.seats && { color: C.green }]}>{used}/{t.seats}</Text>
            </View>
            {lay.chairs.map((p, i) => {
                const g = seatGuests[i];
                const style = [
                    d.chair,
                    { left: p.x * k, top: p.y * k, width: CH * k, height: CH * k, borderRadius: 7 * k },
                    g ? { backgroundColor: SIDE_COLOR[g.side], borderColor: SIDE_COLOR[g.side] } : d.chairFree,
                    activeChair === i && d.chairActive,
                ];
                const label = g ? initials(g.name) : chairLabel === 'number' ? String(i + 1) : '';
                const txt = label ? <Text style={[d.chairTxt, { fontSize: 8 * k }, !g && { color: C.muted }]}>{label}</Text> : null;
                return onChair ? (
                    <Pressable key={i} onPress={() => onChair(i)} hitSlop={4} style={style}>{txt}</Pressable>
                ) : (
                    <View key={i} style={style}>{txt}</View>
                );
            })}
        </View>
    );
}

const DECOR_ICON: Record<DecorKind, IconName> = { stage: 'mic-outline', dance: 'sparkles-outline', entrance: 'enter-outline', dj: 'headset-outline' };

function DecorDrawing({ item, label, selected }: { item: DecorItem; label: string; selected: boolean }) {
    const box = decorBox(item);
    const vertical = item.rot === 90;
    const look =
        item.kind === 'stage' ? d.stage : item.kind === 'dance' ? d.dance : item.kind === 'entrance' ? d.entrance : d.dj;
    const dark = item.kind === 'entrance' || item.kind === 'dj';
    return (
        <View style={[d.decor, look, { width: box.w, height: box.h }, selected && d.decorSel]}>
            <View style={[d.decorRow, vertical && item.kind !== 'dance' && { transform: [{ rotate: '-90deg' }] }]}>
                <Ionicons name={DECOR_ICON[item.kind]} size={item.kind === 'dance' ? 20 : 14} color={dark ? '#fff' : '#9C8358'} />
                <Text style={[d.decorTxt, dark && { color: '#fff' }]} numberOfLines={1}>{label}</Text>
            </View>
        </View>
    );
}

/* ───────── the editor ───────── */

type Sel = { kind: 'table' | 'decor'; id: string } | null;
type Msg = { text: string; tone: 'info' | 'warn' | 'ok' };

interface Props {
    state: SeatState;
    s: Record<string, string>;
    onChange: (p: Partial<SeatState>) => void;
    onUndo: () => void;
    onRedo: () => void;
    canUndo: boolean;
    canRedo: boolean;
}

export default function SeatingEditor({ state, s: t, onChange, onUndo, onRedo, canUndo, canRedo }: Props) {
    const { tables, guests, decor, hall } = state;
    const H = HALL[hall];
    const [area, setArea] = useState({ w: 0, h: 0 });
    const [sel, setSel] = useState<Sel>(null);
    const [msg, setMsg] = useState<Msg | null>(null);
    const [adding, setAdding] = useState(false);
    const [seatingId, setSeatingId] = useState<string | null>(null);

    // View transform: screen = offset + zoom * hallPoint
    const zoom = useSharedValue(1);
    const ox = useSharedValue(0);
    const oy = useSharedValue(0);
    const minZoom = useRef(0.3);
    const pinching = useRef(false);
    const lastFocal = useRef({ x: 0, y: 0 });
    const live = useRef({ state, area, onChange, t, H });
    useEffect(() => { live.current = { state, area, onChange, t, H }; });

    const clampOffset = (x: number, y: number, z: number) => {
        const { area: A, H: hh } = live.current;
        const ww = hh.w * z, wh = hh.h * z, m = 48;
        return {
            x: ww <= A.w ? (A.w - ww) / 2 : clamp(x, A.w - ww - m, m),
            y: wh <= A.h ? (A.h - wh) / 2 : clamp(y, A.h - wh - m, m),
        };
    };
    const setView = (z: number, x: number, y: number, animate: boolean) => {
        const o = clampOffset(x, y, z);
        if (animate) { zoom.value = withTiming(z); ox.value = withTiming(o.x); oy.value = withTiming(o.y); }
        else { zoom.value = z; ox.value = o.x; oy.value = o.y; }
    };
    const fit = (animate = true) => {
        const { area: A, H: hh } = live.current;
        if (!A.w) return;
        const z = Math.min(A.w / hh.w, A.h / hh.h);
        minZoom.current = z * 0.85;
        setView(z, (A.w - hh.w * z) / 2, (A.h - hh.h * z) / 2, animate);
    };
    const zoomAt = (factor: number, fx: number, fy: number, animate: boolean) => {
        const z0 = zoom.value;
        const z1 = clamp(z0 * factor, minZoom.current, MAX_ZOOM);
        setView(z1, fx - (fx - ox.value) * (z1 / z0), fy - (fy - oy.value) * (z1 / z0), animate);
    };
    // Fit the whole hall when the screen is measured or the hall size changes.
    useEffect(() => { fit(false); }, [area.w, area.h, hall]); // eslint-disable-line react-hooks/exhaustive-deps

    const hallPan = usePanGesture({
        runOnJS: true,
        maxPointers: 1,
        onUpdate: e => {
            if (pinching.current) return;
            const o = clampOffset(ox.value + e.changeX, oy.value + e.changeY, zoom.value);
            ox.value = o.x; oy.value = o.y;
        },
    });
    const pinch = usePinchGesture({
        runOnJS: true,
        onActivate: e => { pinching.current = true; lastFocal.current = { x: e.focalX, y: e.focalY }; },
        onUpdate: e => {
            const z0 = zoom.value;
            const z1 = clamp(z0 * e.scaleChange, minZoom.current, MAX_ZOOM);
            const f = { x: e.focalX, y: e.focalY };
            const nx = f.x - (f.x - ox.value) * (z1 / z0) + (f.x - lastFocal.current.x);
            const ny = f.y - (f.y - oy.value) * (z1 / z0) + (f.y - lastFocal.current.y);
            lastFocal.current = f;
            zoom.value = z1;
            const o = clampOffset(nx, ny, z1);
            ox.value = o.x; oy.value = o.y;
        },
        onFinalize: () => { pinching.current = false; },
    });
    const hallGesture = useSimultaneousGestures(hallPan, pinch);

    const HW = H.w, HH = H.h;
    const worldStyle = useAnimatedStyle(() => ({
        transform: [
            { translateX: ox.value - (HW / 2) * (1 - zoom.value) },
            { translateY: oy.value - (HH / 2) * (1 - zoom.value) },
            { scale: zoom.value },
        ],
    }));

    /* data helpers */
    const byTable = useMemo(() => {
        const m: Record<string, Record<number, Guest>> = {};
        for (const g of guests) if (g.tableId != null && g.seat != null) (m[g.tableId] ||= {})[g.seat] = g;
        return m;
    }, [guests]);
    const layouts = useMemo(() => Object.fromEntries(tables.map(x => [x.id, tableLayout(x)])), [tables]);
    const unseated = guests.filter(g => g.tableId == null && g.status !== 'declined');
    const seatedCount = guests.filter(g => g.tableId != null).length;
    const chairsTotal = tables.reduce((n, x) => n + x.seats, 0);
    const selTable = sel?.kind === 'table' ? tables.find(x => x.id === sel.id) ?? null : null;
    const selDecor = sel?.kind === 'decor' ? decor.find(x => x.id === sel.id) ?? null : null;

    const handlers = useRef({
        selectTable: (id: string) => setSel({ kind: 'table', id }),
        selectDecor: (id: string) => setSel({ kind: 'decor', id }),
        moveTable: (id: string, x: number, y: number) => {
            const { state: st, onChange: ch } = live.current;
            const cur = st.tables.find(k => k.id === id);
            if (!cur || (Math.abs(cur.x - x) < 0.5 && Math.abs(cur.y - y) < 0.5)) return;
            ch({ tables: st.tables.map(k => (k.id === id ? { ...k, x, y } : k)) });
        },
        moveDecor: (id: string, x: number, y: number) => {
            const { state: st, onChange: ch } = live.current;
            const cur = st.decor.find(k => k.id === id);
            if (!cur || (Math.abs(cur.x - x) < 0.5 && Math.abs(cur.y - y) < 0.5)) return;
            ch({ decor: st.decor.map(k => (k.id === id ? { ...k, x, y } : k)) });
        },
    }).current;

    /** Hall point at the middle of what is on screen now (new items appear there). */
    const viewCenter = (w: number, h: number) => {
        const z = zoom.value || 1;
        const cx = (area.w / 2 - ox.value) / z, cy = (area.h / 2 - oy.value) / z;
        return keepInside(cx - w / 2, cy - h / 2, w, h, H.w, H.h);
    };
    const addTable = (shape: 'round' | 'rect') => {
        const n = tables.reduce((m, x) => Math.max(m, Number(x.name) || 0), 0) + 1;
        const base: TableT = { id: newId(), name: String(n), shape, seats: shape === 'round' ? 8 : 10, x: 0, y: 0, rot: 0 };
        const lay = tableLayout(base);
        const p = viewCenter(lay.w, lay.h);
        onChange({ tables: [...tables, { ...base, ...p }] });
        setSel({ kind: 'table', id: base.id });
        setAdding(false);
        setMsg({ text: t.tableAdded, tone: 'ok' });
    };
    const addDecor = (kind: DecorKind) => {
        const item: DecorItem = { id: `d${Date.now()}`, kind, x: 0, y: 0, rot: 0 };
        const b = decorBox(item);
        const p = viewCenter(b.w, b.h);
        onChange({ decor: [...decor, { ...item, ...p }] });
        setSel({ kind: 'decor', id: item.id });
        setAdding(false);
    };
    const changeChairs = (delta: number) => {
        if (!selTable) return;
        const next = clamp(selTable.seats + delta, 2, 16);
        const highest = guests.reduce((m, g) => (g.tableId === selTable.id && g.seat != null ? Math.max(m, g.seat) : m), -1);
        if (next <= highest) { setMsg({ text: t.chairsBusy, tone: 'warn' }); return; }
        const nt = { ...selTable, seats: next };
        const lay = tableLayout(nt);
        onChange({ tables: tables.map(k => (k.id === nt.id ? { ...nt, ...keepInside(nt.x, nt.y, lay.w, lay.h, H.w, H.h) } : k)) });
    };
    const rotateTable = () => {
        if (!selTable || selTable.shape !== 'rect') return;
        const nt: TableT = { ...selTable, rot: selTable.rot === 90 ? 0 : 90 };
        const before = tableLayout(selTable), after = tableLayout(nt);
        // Rotate around the table centre.
        const x = selTable.x + before.w / 2 - after.w / 2, y = selTable.y + before.h / 2 - after.h / 2;
        onChange({ tables: tables.map(k => (k.id === nt.id ? { ...nt, ...keepInside(x, y, after.w, after.h, H.w, H.h) } : k)) });
    };
    const rotateDecor = () => {
        if (!selDecor) return;
        const nd: DecorItem = { ...selDecor, rot: selDecor.rot === 90 ? 0 : 90 };
        const before = decorBox(selDecor), after = decorBox(nd);
        const x = selDecor.x + before.w / 2 - after.w / 2, y = selDecor.y + before.h / 2 - after.h / 2;
        onChange({ decor: decor.map(k => (k.id === nd.id ? { ...nd, ...keepInside(x, y, after.w, after.h, H.w, H.h) } : k)) });
    };
    const removeSelected = () => {
        if (selTable) {
            onChange({
                tables: tables.filter(k => k.id !== selTable.id),
                guests: guests.map(g => (g.tableId === selTable.id ? { ...g, tableId: undefined, seat: undefined } : g)),
            });
            setMsg({ text: t.tableRemoved, tone: 'info' });
        } else if (selDecor) {
            onChange({ decor: decor.filter(k => k.id !== selDecor.id) });
        }
        setSel(null);
    };
    const renameTable = (name: string) => {
        const v = name.trim();
        if (!selTable || !v || v === selTable.name) return;
        onChange({ tables: tables.map(k => (k.id === selTable.id ? { ...k, name: v } : k)) });
    };
    const changeHall = () => {
        const order: HallSize[] = ['S', 'M', 'L'];
        const next = order[(order.indexOf(hall) + 1) % order.length];
        const N = HALL[next];
        onChange({
            hall: next,
            tables: tables.map(k => { const l = tableLayout(k); return { ...k, ...keepInside(k.x, k.y, l.w, l.h, N.w, N.h) }; }),
            decor: decor.map(k => { const b = decorBox(k); return { ...k, ...keepInside(k.x, k.y, b.w, b.h, N.w, N.h) }; }),
        });
    };

    const banner: Msg = msg ?? (unseated.length
        ? { text: `${t.withoutSeat}: ${unseated.length}. ${t.hallHint}`, tone: 'info' }
        : { text: t.allSeated, tone: 'ok' });

    const Tool = ({ icon, onPress, disabled }: { icon: IconName; onPress: () => void; disabled?: boolean }) => (
        <Pressable onPress={onPress} disabled={disabled} hitSlop={4} style={({ pressed }) => [d.fab, disabled && { opacity: 0.3 }, pressed && { transform: [{ scale: 0.9 }] }]}>
            <Ionicons name={icon} size={19} color={C.ink} />
        </Pressable>
    );
    const BarBtn = ({ icon, label, onPress, danger }: { icon: IconName; label: string; onPress: () => void; danger?: boolean }) => (
        <Pressable onPress={onPress} style={({ pressed }) => [d.barBtn, danger && { backgroundColor: C.redSoft, borderColor: C.redSoft }, pressed && { opacity: 0.7 }]}>
            <Ionicons name={icon} size={17} color={danger ? C.red : C.ink} />
            <Text style={[d.barBtnTxt, danger && { color: C.red }]} numberOfLines={1}>{label}</Text>
        </Pressable>
    );

    const seatingTable = tables.find(x => x.id === seatingId) ?? null;

    return (
        <View style={{ flex: 1 }}>
            <View style={[d.banner, banner.tone === 'warn' && d.bannerWarn, banner.tone === 'ok' && d.bannerOk]}>
                <Ionicons
                    name={banner.tone === 'warn' ? 'alert-circle' : banner.tone === 'ok' ? 'checkmark-circle' : 'information-circle'}
                    size={18}
                    color={banner.tone === 'warn' ? C.red : banner.tone === 'ok' ? C.green : C.gold}
                />
                <Text style={d.bannerTxt} numberOfLines={2}>{banner.text}</Text>
                {msg ? <Pressable onPress={() => setMsg(null)} hitSlop={8}><Ionicons name="close" size={16} color={C.muted} /></Pressable> : null}
            </View>

            {/* The hall */}
            <View style={d.viewport} onLayout={(e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
                <GestureDetector gesture={hallGesture}>
                    <View style={StyleSheet.absoluteFill}>
                        <Animated.View style={[d.world, { width: H.w, height: H.h }, worldStyle]}>
                            {Array.from({ length: Math.floor(H.w / 100) }, (_, i) => (
                                <View key={`v${i}`} style={[d.gridV, { left: (i + 1) * 100 }]} />
                            ))}
                            {Array.from({ length: Math.floor(H.h / 100) }, (_, i) => (
                                <View key={`h${i}`} style={[d.gridH, { top: (i + 1) * 100 }]} />
                            ))}
                            {area.w > 0 && decor.map(item => {
                                const b = decorBox(item);
                                return (
                                    <Draggable key={item.id} id={item.id} x={item.x} y={item.y} w={b.w} h={b.h} hall={H} zoom={zoom} hallPan={hallPan}
                                        onSelect={handlers.selectDecor} onMove={handlers.moveDecor}>
                                        <DecorDrawing item={item} label={t[`decor_${item.kind}`]} selected={sel?.id === item.id} />
                                    </Draggable>
                                );
                            })}
                            {area.w > 0 && tables.map(tb => {
                                const lay = layouts[tb.id];
                                return (
                                    <Draggable key={tb.id} id={tb.id} x={tb.x} y={tb.y} w={lay.w} h={lay.h} hall={H} zoom={zoom} hallPan={hallPan}
                                        onSelect={handlers.selectTable} onMove={handlers.moveTable}>
                                        <TableDrawing t={tb} lay={lay} seatGuests={byTable[tb.id] || {}} selected={sel?.id === tb.id} />
                                    </Draggable>
                                );
                            })}
                        </Animated.View>
                    </View>
                </GestureDetector>

                <View style={d.tools}>
                    <Tool icon="add" onPress={() => zoomAt(1.3, area.w / 2, area.h / 2, true)} />
                    <Tool icon="remove" onPress={() => zoomAt(1 / 1.3, area.w / 2, area.h / 2, true)} />
                    <Tool icon="scan-outline" onPress={() => fit(true)} />
                    <View style={{ height: 4 }} />
                    <Tool icon="arrow-undo" onPress={onUndo} disabled={!canUndo} />
                    <Tool icon="arrow-redo" onPress={onRedo} disabled={!canRedo} />
                </View>
                <View style={d.hallTag}>
                    <Text style={d.hallTagTxt}>{tables.length} {t.tablesN} · {chairsTotal} {t.chairsN} · {seatedCount}/{guests.length}</Text>
                </View>
            </View>

            {/* Context bar: what you can do with the selected item */}
            <View style={d.bar}>
                {selTable ? (
                    <>
                        <View style={d.barHead}>
                            <Text style={d.barKicker}>{t.table}</Text>
                            <TextInput key={selTable.id} defaultValue={selTable.name} onEndEditing={e => renameTable(e.nativeEvent.text)}
                                style={d.barName} maxLength={16} returnKeyType="done" />
                            <Text style={d.barMeta}>{Object.keys(byTable[selTable.id] || {}).length}/{selTable.seats} {t.taken}</Text>
                            <Pressable onPress={() => setSel(null)} hitSlop={10} style={d.barClose}><Ionicons name="close" size={18} color={C.ink} /></Pressable>
                        </View>
                        <View style={d.barRow}>
                            <BarBtn icon="remove-circle-outline" label={t.chairMinus} onPress={() => changeChairs(-1)} />
                            <BarBtn icon="add-circle-outline" label={t.chairPlus} onPress={() => changeChairs(1)} />
                            {selTable.shape === 'rect' ? <BarBtn icon="refresh" label={t.rotate} onPress={rotateTable} /> : null}
                            <BarBtn icon="trash-outline" label="" onPress={removeSelected} danger />
                        </View>
                        <GoldButton label={t.seatGuests} icon="people" onPress={() => setSeatingId(selTable.id)} style={{ marginTop: 10 }} />
                    </>
                ) : selDecor ? (
                    <>
                        <View style={d.barHead}>
                            <Ionicons name={DECOR_ICON[selDecor.kind]} size={20} color={C.gold} />
                            <Text style={[d.barName, { flex: 1 }]}>{t[`decor_${selDecor.kind}`]}</Text>
                            <Pressable onPress={() => setSel(null)} hitSlop={10} style={d.barClose}><Ionicons name="close" size={18} color={C.ink} /></Pressable>
                        </View>
                        <View style={d.barRow}>
                            <BarBtn icon="refresh" label={t.rotate} onPress={rotateDecor} />
                            <BarBtn icon="trash-outline" label={t.remove} onPress={removeSelected} danger />
                        </View>
                        <Text style={d.barHint}>{t.dragHint}</Text>
                    </>
                ) : (
                    <>
                        <View style={d.barRow}>
                            <Pressable onPress={() => setAdding(true)} style={({ pressed }) => [d.addBtn, pressed && { opacity: 0.9 }]}>
                                <Ionicons name="add" size={20} color="#fff" />
                                <Text style={d.addBtnTxt}>{t.addToHall}</Text>
                            </Pressable>
                            <Pressable onPress={changeHall} style={d.hallBtn}>
                                <Ionicons name="resize-outline" size={17} color={C.ink} />
                                <Text style={d.barBtnTxt}>{t.hallSize}: {t[`hall_${hall}`]}</Text>
                            </Pressable>
                        </View>
                        <Text style={d.barHint}>{t.gestureTip}</Text>
                    </>
                )}
            </View>

            {/* Add to the hall */}
            <Sheet visible={adding} title={t.addToHall} onClose={() => setAdding(false)}>
                <View style={d.addGrid}>
                    {([
                        { key: 'round', label: t.round, sub: t.roundSub, onPress: () => addTable('round') },
                        { key: 'rect', label: t.rect, sub: t.rectSub, onPress: () => addTable('rect') },
                        { key: 'stage', label: t.decor_stage, sub: t.stageSub, onPress: () => addDecor('stage') },
                        { key: 'dance', label: t.decor_dance, sub: t.danceSub, onPress: () => addDecor('dance') },
                        { key: 'dj', label: t.decor_dj, sub: t.djSub, onPress: () => addDecor('dj') },
                        { key: 'entrance', label: t.decor_entrance, sub: t.entranceSub, onPress: () => addDecor('entrance') },
                    ] as const).map(x => (
                        <Pressable key={x.key} onPress={x.onPress} style={({ pressed }) => [d.addTile, pressed && { backgroundColor: C.goldFaint }]}>
                            <View style={d.addPic}>
                                {x.key === 'round' ? <View style={[d.picTable, { width: 30, height: 30, borderRadius: 15 }]} />
                                    : x.key === 'rect' ? <View style={[d.picTable, { width: 44, height: 20, borderRadius: 5 }]} />
                                        : <Ionicons name={DECOR_ICON[x.key]} size={24} color={C.gold} />}
                            </View>
                            <Text style={d.addLabel}>{x.label}</Text>
                            <Text style={d.addSub}>{x.sub}</Text>
                        </Pressable>
                    ))}
                </View>
            </Sheet>

            {/* Seat guests at one table */}
            <Sheet visible={!!seatingTable} title={seatingTable ? `${t.table} ${seatingTable.name}` : ''} onClose={() => setSeatingId(null)}>
                {seatingTable ? (
                    <TableSeating
                        key={seatingTable.id}
                        table={seatingTable}
                        guests={guests}
                        tableName={id => tables.find(x => x.id === id)?.name ?? ''}
                        t={t}
                        onGuests={gs => onChange({ guests: gs })}
                    />
                ) : null}
            </Sheet>
        </View>
    );
}

/* ───────── large view of one table: tap a chair, choose who sits there ───────── */

function TableSeating({ table, guests, tableName, t, onGuests }: {
    table: TableT; guests: Guest[]; tableName: (id: string) => string; t: Record<string, string>; onGuests: (g: Guest[]) => void;
}) {
    const lay = tableLayout(table);
    const maxW = Dimensions.get('window').width - 48;
    const k = Math.min(2, maxW / lay.w, 300 / lay.h);
    const [chair, setChair] = useState<number | null>(null);
    const [moving, setMoving] = useState<string | null>(null);
    const [who, setWho] = useState<'free' | 'all'>('free');
    const [q, setQ] = useState('');
    const [note, setNote] = useState<Msg | null>(null);

    const seatGuests: Record<number, Guest> = {};
    for (const g of guests) if (g.tableId === table.id && g.seat != null) seatGuests[g.seat] = g;
    const occupant = chair != null ? seatGuests[chair] : undefined;

    const assign = (guestId: string, seat: number) => {
        const g = guests.find(x => x.id === guestId);
        // The new place replaces the old one: one guest can never hold two chairs.
        onGuests(guests.map(x => (x.id === guestId ? { ...x, tableId: table.id, seat } : x)));
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setNote({ text: `${g?.name ?? ''} → ${t.seat} ${seat + 1}`, tone: 'ok' });
        setChair(null); setMoving(null); setQ('');
    };
    const onChair = (i: number) => {
        const g = seatGuests[i];
        if (moving) {
            if (g && g.id !== moving) { setNote({ text: `${t.chairTaken}: ${g.name}`, tone: 'warn' }); return; }
            assign(moving, i);
            return;
        }
        setNote(null);
        setChair(chair === i ? null : i);
    };
    const unseat = (g: Guest) => {
        onGuests(guests.map(x => (x.id === g.id ? { ...x, tableId: undefined, seat: undefined } : x)));
        setNote({ text: `${g.name}: ${t.unseated}`, tone: 'info' });
        setChair(null);
    };

    const needle = q.trim().toLowerCase();
    const candidates = guests.filter(g =>
        g.status !== 'declined' &&
        (who === 'all' ? !(g.tableId === table.id) : g.tableId == null) &&
        (!needle || g.name.toLowerCase().includes(needle)));

    return (
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={d.bigWrap}>
                <TableDrawing t={table} lay={lay} seatGuests={seatGuests} scale={k} onChair={onChair} activeChair={chair} chairLabel="number" />
            </View>

            {note ? (
                <View style={[d.banner, { marginHorizontal: 0 }, note.tone === 'warn' && d.bannerWarn, note.tone === 'ok' && d.bannerOk]}>
                    <Ionicons name={note.tone === 'warn' ? 'alert-circle' : note.tone === 'ok' ? 'checkmark-circle' : 'information-circle'} size={18}
                        color={note.tone === 'warn' ? C.red : note.tone === 'ok' ? C.green : C.gold} />
                    <Text style={d.bannerTxt}>{note.text}</Text>
                </View>
            ) : null}

            {moving ? (
                <View style={[d.banner, { marginHorizontal: 0 }]}>
                    <Ionicons name="swap-horizontal" size={18} color={C.gold} />
                    <Text style={d.bannerTxt}>{t.moveMode}</Text>
                    <Pressable onPress={() => setMoving(null)} hitSlop={8}><Text style={d.link}>{t.cancel}</Text></Pressable>
                </View>
            ) : chair == null ? (
                <>
                    <Text style={d.sheetHint}>{t.chooseChair}</Text>
                    {Object.keys(seatGuests).length ? (
                        <View style={d.seatedList}>
                            {lay.chairs.map((_, i) => seatGuests[i] ? (
                                <Pressable key={i} onPress={() => setChair(i)} style={d.seatedRow}>
                                    <Text style={d.seatNo}>{i + 1}</Text>
                                    <Avatar name={seatGuests[i].name} color={SIDE_COLOR[seatGuests[i].side]} size={30} />
                                    <Text style={d.seatedName} numberOfLines={1}>{seatGuests[i].name}</Text>
                                </Pressable>
                            ) : null)}
                        </View>
                    ) : null}
                </>
            ) : occupant ? (
                <View style={d.guestCard}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                        <Avatar name={occupant.name} color={SIDE_COLOR[occupant.side]} size={46} />
                        <View style={{ flex: 1 }}>
                            <Text style={d.gcName}>{occupant.name}</Text>
                            <Text style={d.gcSub}>{t[`side_${occupant.side}`]} · {t.seat} {chair + 1}</Text>
                        </View>
                    </View>
                    <View style={[d.barRow, { marginTop: 14 }]}>
                        <Pressable onPress={() => { setMoving(occupant.id); setChair(null); }} style={[d.barBtn, { flex: 1 }]}>
                            <Ionicons name="swap-horizontal" size={17} color={C.ink} /><Text style={d.barBtnTxt}>{t.moveTo}</Text>
                        </Pressable>
                        <Pressable onPress={() => unseat(occupant)} style={[d.barBtn, { flex: 1, backgroundColor: C.redSoft, borderColor: C.redSoft }]}>
                            <Ionicons name="exit-outline" size={17} color={C.red} /><Text style={[d.barBtnTxt, { color: C.red }]}>{t.unseat}</Text>
                        </Pressable>
                    </View>
                </View>
            ) : (
                <View>
                    <Text style={d.pickTitle}>{t.chairWord} {chair + 1} — {t.whoSits}</Text>
                    <Segmented options={[{ key: 'free', label: t.onlyFree }, { key: 'all', label: t.everyone }]} value={who} onChange={setWho} />
                    <View style={d.search}>
                        <Ionicons name="search" size={17} color={C.muted} />
                        <TextInput value={q} onChangeText={setQ} placeholder={t.search} placeholderTextColor={C.muted} style={d.searchInput} />
                    </View>
                    {candidates.length === 0 ? <Text style={d.sheetHint}>{t.noOneFree}</Text> : null}
                    {candidates.slice(0, 40).map(g => (
                        <Pressable key={g.id} onPress={() => assign(g.id, chair)} style={({ pressed }) => [d.pickRow, pressed && { backgroundColor: C.goldFaint }]}>
                            <Avatar name={g.name} color={SIDE_COLOR[g.side]} size={34} />
                            <View style={{ flex: 1 }}>
                                <Text style={d.seatedName} numberOfLines={1}>{g.name}</Text>
                                <Text style={d.gcSub}>{t[`side_${g.side}`]}{g.tableId ? ` · ${t.currently}: ${t.table} ${tableName(g.tableId)}` : ''}</Text>
                            </View>
                            <Ionicons name="add-circle" size={24} color={C.gold} />
                        </Pressable>
                    ))}
                </View>
            )}
        </ScrollView>
    );
}

const d = StyleSheet.create({
    banner: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.goldFaint, borderWidth: 1, borderColor: C.goldSoft, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, marginHorizontal: 16, marginBottom: 10 },
    bannerWarn: { backgroundColor: C.redSoft, borderColor: '#F3CFC9' },
    bannerOk: { backgroundColor: C.greenSoft, borderColor: '#CFE6D7' },
    bannerTxt: { flex: 1, fontFamily: F.bodyMedium, fontSize: 13, color: C.ink, lineHeight: 18 },
    link: { fontFamily: F.bodySemi, fontSize: 13, color: C.gold },

    viewport: { flex: 1, marginHorizontal: 16, borderRadius: 24, backgroundColor: '#ECE5DA', overflow: 'hidden', borderWidth: 1, borderColor: C.line },
    world: { position: 'absolute', left: 0, top: 0, backgroundColor: C.floor, borderRadius: 18, borderWidth: 3, borderColor: '#D8CBB6' },
    gridV: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(160,140,110,0.10)' },
    gridH: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: 'rgba(160,140,110,0.10)' },
    tools: { position: 'absolute', right: 10, top: 10, gap: 8 },
    fab: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line, ...shadow(2) },
    hallTag: { position: 'absolute', left: 10, top: 10, backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
    hallTagTxt: { fontFamily: F.bodySemi, fontSize: 11, color: C.ink2 },

    tBody: { position: 'absolute', backgroundColor: '#FFFDF8', borderWidth: 1.5, borderColor: '#E0D0B3', alignItems: 'center', justifyContent: 'center', ...shadow(2) },
    tBodySel: { borderColor: C.gold, borderWidth: 3, backgroundColor: '#FFF9EA' },
    tInner: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: 1, borderColor: '#F1E6D0' },
    tName: { fontFamily: F.display, color: C.ink, maxWidth: '88%', textAlign: 'center' },
    tCount: { fontFamily: F.bodySemi, color: C.muted },
    chair: { position: 'absolute', borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', ...shadow(1) },
    chairFree: { backgroundColor: '#FFFFFF', borderColor: '#D6C8B2' },
    chairActive: { borderColor: C.ink, borderWidth: 3, transform: [{ scale: 1.12 }] },
    chairTxt: { fontFamily: F.bodyBold, color: '#fff' },

    decor: { alignItems: 'center', justifyContent: 'center', borderRadius: 14, overflow: 'hidden' },
    decorSel: { borderWidth: 3, borderColor: C.gold, borderStyle: 'solid' },
    decorRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    decorTxt: { fontFamily: F.bodySemi, fontSize: 12, letterSpacing: 1.2, color: '#8C7550' },
    stage: { backgroundColor: '#E8DBC2', borderWidth: 1.5, borderColor: '#D1BE9A', ...shadow(1) },
    dance: { backgroundColor: 'rgba(201,162,74,0.10)', borderWidth: 2, borderColor: '#D8BF84', borderStyle: 'dashed', borderRadius: 20 },
    entrance: { backgroundColor: C.ink, borderRadius: 8 },
    dj: { backgroundColor: '#4A3B2E', borderRadius: 12, ...shadow(1) },

    bar: { marginHorizontal: 16, marginTop: 10, marginBottom: 8, backgroundColor: '#fff', borderRadius: 20, padding: 12, borderWidth: 1, borderColor: C.line, ...shadow(1) },
    barHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
    barKicker: { fontFamily: F.bodyMedium, fontSize: 12, color: C.muted },
    barName: { fontFamily: F.display, fontSize: 24, color: C.ink, paddingVertical: 0, minWidth: 50, flexShrink: 1 },
    barMeta: { flex: 1, fontFamily: F.bodyMedium, fontSize: 12, color: C.muted, textAlign: 'right' },
    barClose: { width: 32, height: 32, borderRadius: 16, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
    barRow: { flexDirection: 'row', gap: 8 },
    barBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 12, height: 42, borderRadius: 13, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, flexGrow: 1 },
    barBtnTxt: { fontFamily: F.bodySemi, fontSize: 13, color: C.ink },
    barHint: { fontFamily: F.body, fontSize: 11, color: C.muted, marginTop: 8, textAlign: 'center' },
    addBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: C.ink, borderRadius: 14, height: 48 },
    addBtnTxt: { fontFamily: F.bodySemi, fontSize: 15, color: '#fff' },
    hallBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 48, borderRadius: 14, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line },

    addGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 6 },
    addTile: { width: '48.4%', backgroundColor: '#fff', borderRadius: 18, padding: 14, borderWidth: 1, borderColor: C.line },
    addPic: { height: 40, justifyContent: 'center', marginBottom: 8 },
    picTable: { borderWidth: 2, borderColor: C.gold, backgroundColor: C.goldFaint },
    addLabel: { fontFamily: F.bodySemi, fontSize: 14, color: C.ink },
    addSub: { fontFamily: F.body, fontSize: 11, color: C.muted, marginTop: 2 },

    bigWrap: { alignItems: 'center', paddingVertical: 10, marginBottom: 6 },
    sheetHint: { fontFamily: F.body, fontSize: 13, color: C.muted, textAlign: 'center', marginVertical: 8, lineHeight: 18 },
    seatedList: { marginTop: 6, gap: 6 },
    seatedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderRadius: 14, padding: 8, borderWidth: 1, borderColor: C.line },
    seatNo: { width: 22, fontFamily: F.bodyBold, fontSize: 13, color: C.gold, textAlign: 'center' },
    seatedName: { flex: 1, fontFamily: F.bodySemi, fontSize: 14, color: C.ink },
    guestCard: { backgroundColor: '#fff', borderRadius: 18, padding: 14, borderWidth: 1, borderColor: C.line },
    gcName: { fontFamily: F.bodySemi, fontSize: 16, color: C.ink },
    gcSub: { fontFamily: F.body, fontSize: 12, color: C.muted, marginTop: 2 },
    pickTitle: { fontFamily: F.displaySemi, fontSize: 20, color: C.ink, marginBottom: 10 },
    search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, height: 44, marginVertical: 10 },
    searchInput: { flex: 1, fontFamily: F.body, fontSize: 14, color: C.ink, paddingVertical: 0 },
    pickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 6, borderRadius: 12 },
});
