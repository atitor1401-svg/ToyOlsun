// Mənim Toyum — wedding studio.
// Signed in + beta access → saved to Toy Olsun (lib/weddingStudio.ts). Otherwise a demo kept on this phone.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Share, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import SeatingEditor, { type SeatState } from './SeatingEditor';
import { STR } from './i18n';
import { useAuth } from '@/lib/auth/AuthProvider';
import { claimSlug, createSyncer, inviteLink, loadOrCreateWedding, publicLink, readLocalCopy, saveLocalCopy, studioAccess } from '@/lib/weddingStudio';
import { C, F, SIDE_COLOR, STATUS_COLOR, shadow } from './theme';
import { Avatar, Card, Chip, Field, GoldButton, SectionTitle, Segmented, Sheet, Stepper, type IconName } from './ui';
import {
    SIDES, STATUSES, STORE_KEY, daysUntil, newId, sampleData,
    type Guest, type Lang, type ProgramItem, type Side, type Status, type StudioData, type TableT, type VendorRole,
} from './model';

type Tab = 'home' | 'guests' | 'seating' | 'program' | 'share';
type T = Record<string, string>;
const TABS: { key: Tab; icon: IconName; iconOn: IconName; label: string }[] = [
    { key: 'home', icon: 'heart-outline', iconOn: 'heart', label: 'tabHome' },
    { key: 'guests', icon: 'people-outline', iconOn: 'people', label: 'tabGuests' },
    { key: 'seating', icon: 'grid-outline', iconOn: 'grid', label: 'tabSeating' },
    { key: 'program', icon: 'time-outline', iconOn: 'time', label: 'tabProgram' },
    { key: 'share', icon: 'paper-plane-outline', iconOn: 'paper-plane', label: 'tabShare' },
];
const VENDOR_ICON: Record<VendorRole, IconName> = {
    singer: 'mic-outline', tamada: 'chatbubbles-outline', dj: 'musical-notes-outline',
    photo: 'camera-outline', video: 'videocam-outline', decor: 'flower-outline',
};
const MONTHS: Record<Lang, string[]> = {
    az: ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr'],
    ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
    en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};
function fmtDate(iso: string, lang: Lang) {
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d || m > 12) return iso;
    return lang === 'en' ? `${MONTHS.en[m - 1]} ${d}, ${y}` : `${d} ${MONTHS[lang][m - 1]} ${y}`;
}
const LANGS: Lang[] = ['az', 'ru', 'en'];
/** Quick-add gets a real time: 30 min after the latest event (or 18:00). */
function nextTime(p: ProgramItem[]) {
    const mins = p.map(x => /^(\d{2}):(\d{2})$/.exec(x.time)).filter(Boolean).map(m => Number(m![1]) * 60 + Number(m![2]));
    const m = mins.length ? Math.min(23 * 60 + 30, Math.max(...mins) + 30) : 18 * 60;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

type Snap = SeatState;

export default function WeddingStudio({ onClose }: { onClose?: () => void }) {
    const [lang, setLang] = useState<Lang>('az');
    const t = STR[lang];
    const [tab, setTab] = useState<Tab>('home');
    const [data, setData] = useState<StudioData>(() => sampleData());
    const [loaded, setLoaded] = useState(false);
    const [saved, setSaved] = useState(true);
    const dataRef = useRef(data);
    useEffect(() => { dataRef.current = data; });
    const hist = useRef<{ past: Snap[]; future: Snap[] }>({ past: [], future: [] });
    const [, bump] = useState(0);

    // demo = on this phone only (not signed in / no beta access); cloud = saved to Toy Olsun
    const { user } = useAuth();
    const [mode, setMode] = useState<'loading' | 'demo' | 'cloud' | 'error'>('loading');
    const [sync, setSync] = useState<'saved' | 'saving' | 'offline'>('saved');
    const [retry, setRetry] = useState(0);
    const [reload, setReload] = useState(0);
    const syncer = useRef<ReturnType<typeof createSyncer> | null>(null);
    const uidRef = useRef<string | null>(null);
    const fails = useRef(0);
    const slugTried = useRef(false);

    useEffect(() => {
        let alive = true;
        setMode('loading'); setLoaded(false);
        (async () => {
            const uid = user?.id;
            if (uid && (await studioAccess())) {
                try {
                    const cloud = await loadOrCreateWedding(uid);
                    const local = await readLocalCopy(uid);
                    if (!alive) return;
                    syncer.current = createSyncer(cloud.weddingId, cloud.data);
                    uidRef.current = uid;
                    // changes made without internet last time are sent now
                    const start = local?.dirty && local.weddingId === cloud.weddingId
                        ? { ...local.data, wedding: { ...local.data.wedding, slug: cloud.data.wedding.slug } }
                        : cloud.data;
                    hist.current = { past: [], future: [] };
                    setData(start); setMode('cloud'); setLoaded(true);
                } catch {
                    if (alive) setMode('error');
                }
                return;
            }
            const raw = await AsyncStorage.getItem(STORE_KEY).catch(() => null);
            if (!alive) return;
            if (raw) { try { setData({ ...sampleData(), ...JSON.parse(raw) }); } catch { /* keep sample */ } }
            setMode('demo'); setLoaded(true);
        })();
        return () => { alive = false; };
    }, [user?.id, reload]);

    const persist = useCallback(() => {
        AsyncStorage.setItem(STORE_KEY, JSON.stringify(dataRef.current)).then(() => setSaved(true)).catch(() => {});
    }, []);
    // Autosave. Demo: to the phone after 1 s. Cloud: a safety copy on the phone at once,
    // then only the changed rows go to the server 1.2 s after the last edit.
    useEffect(() => {
        if (!loaded) return;
        if (mode === 'demo') {
            setSaved(false);
            const id = setTimeout(persist, 1000);
            return () => clearTimeout(id);
        }
        if (mode !== 'cloud' || !syncer.current || !uidRef.current) return;
        const uid = uidRef.current;
        const wid = syncer.current.weddingId;
        setSync('saving');
        saveLocalCopy(uid, wid, data, true);
        const id = setTimeout(async () => {
            const sent = dataRef.current;
            const res = await syncer.current!.push(sent);
            if (!res.ok) {
                setSync('offline');
                // a few calm retries, then wait for the next edit (no endless requests)
                if (fails.current < 5) { fails.current += 1; setTimeout(() => setRetry(n => n + 1), 4000 * fails.current); }
                return;
            }
            fails.current = 0;
            setSync('saved');
            if (dataRef.current === sent) saveLocalCopy(uid, wid, sent, false);
            const tokens = res.tokens ?? {};
            if (Object.keys(tokens).some(gid => sent.guests.find(g => g.id === gid && !g.token))) {
                setData(d => ({ ...d, guests: d.guests.map(g => (!g.token && tokens[g.id] ? { ...g, token: tokens[g.id] } : g)) }));
            }
            // readable link once both names are filled: ibrahim-aysel-k3x9q2
            const w0 = sent.wedding;
            if (!slugTried.current && w0.slug.startsWith('toy-') && w0.groom.trim() && w0.bride.trim()) {
                slugTried.current = true;
                const slug = await claimSlug(wid, w0.groom, w0.bride);
                if (slug) setData(d => ({ ...d, wedding: { ...d.wedding, slug } }));
            }
        }, 1200);
        return () => clearTimeout(id);
    }, [data, loaded, mode, persist, retry]);

    const patch = useCallback((p: Partial<StudioData>) => setData(d => ({ ...d, ...p })), []);

    // Seating changes are undoable (tables, guests' seats, hall elements, hall size).
    const snap = (d: StudioData): Snap => ({ tables: d.tables, guests: d.guests, decor: d.decor, hall: d.hall });
    const seat = useRef({
        change: (p: Partial<Snap>) => {
            hist.current.past = [...hist.current.past.slice(-59), snap(dataRef.current)];
            hist.current.future = [];
            setData(d => ({ ...d, ...p }));
            bump(v => v + 1);
        },
        undo: () => {
            const h = hist.current;
            const prev = h.past[h.past.length - 1];
            if (!prev) return;
            h.past = h.past.slice(0, -1);
            h.future = [...h.future, snap(dataRef.current)];
            setData(d => ({ ...d, ...prev }));
            bump(v => v + 1);
        },
        redo: () => {
            const h = hist.current;
            const next = h.future[h.future.length - 1];
            if (!next) return;
            h.future = h.future.slice(0, -1);
            h.past = [...h.past, snap(dataRef.current)];
            setData(d => ({ ...d, ...next }));
            bump(v => v + 1);
        },
    }).current;

    const w = data.wedding;

    return (
        <GestureHandlerRootView style={{ flex: 1 }}>
            <SafeAreaView style={st.root} edges={['top', 'bottom']}>
                <View style={st.header}>
                    {onClose ? (
                        <Pressable onPress={onClose} hitSlop={10} style={st.round}>
                            <Ionicons name="chevron-back" size={22} color={C.ink} />
                        </Pressable>
                    ) : null}
                    <View style={{ flex: 1 }}>
                        <Text style={st.title}>{t.title}</Text>
                        <Text style={st.subtitle} numberOfLines={1}>{w.groom || w.bride ? `${w.groom} & ${w.bride}` : t.yourWedding}</Text>
                    </View>
                    {(() => {
                        const ok = mode === 'cloud' ? sync === 'saved' : mode === 'demo' ? saved : false;
                        const off = mode === 'cloud' && sync === 'offline';
                        const label = mode === 'demo' ? t.demo : off ? t.offline : ok ? t.saved : t.saving;
                        return (
                            <View style={[st.savePill, ok && mode === 'cloud' && { backgroundColor: C.greenSoft }, off && { backgroundColor: C.redSoft }]}>
                                <Ionicons
                                    name={mode === 'demo' ? 'phone-portrait-outline' : off ? 'cloud-offline-outline' : ok ? 'cloud-done-outline' : 'cloud-upload-outline'}
                                    size={14} color={off ? C.red : ok && mode === 'cloud' ? C.green : C.muted} />
                                <Text style={[st.saveTxt, ok && mode === 'cloud' && { color: C.green }, off && { color: C.red }]}>{label}</Text>
                            </View>
                        );
                    })()}
                    <Pressable onPress={() => setLang(LANGS[(LANGS.indexOf(lang) + 1) % LANGS.length])} style={st.langBtn} hitSlop={6}>
                        <Text style={st.langTxt}>{lang.toUpperCase()}</Text>
                    </Pressable>
                </View>

                {mode === 'loading' ? (
                    <View style={st.center}><ActivityIndicator color={C.gold} size="large" /></View>
                ) : mode === 'error' ? (
                    <View style={st.center}>
                        <Ionicons name="cloud-offline-outline" size={42} color={C.muted} />
                        <Text style={st.centerTxt}>{t.loadError}</Text>
                        <GoldButton label={t.retry} icon="refresh" onPress={() => setReload(n => n + 1)} style={{ marginTop: 14, minWidth: 180 }} />
                    </View>
                ) : (
                <View style={{ flex: 1 }}>
                    {tab === 'home' && <HomeTab data={data} patch={patch} t={t} lang={lang} go={setTab} />}
                    {tab === 'guests' && <GuestsTab data={data} patch={patch} t={t} />}
                    {tab === 'seating' && (
                        <SeatingEditor
                            state={{ tables: data.tables, guests: data.guests, decor: data.decor, hall: data.hall }} s={t}
                            onChange={seat.change} onUndo={seat.undo} onRedo={seat.redo}
                            canUndo={hist.current.past.length > 0} canRedo={hist.current.future.length > 0}
                        />
                    )}
                    {tab === 'program' && <ProgramTab data={data} patch={patch} t={t} />}
                    {tab === 'share' && <ShareTab data={data} patch={patch} t={t} lang={lang} cloud={mode === 'cloud'} />}
                </View>
                )}

                <View style={st.tabBar}>
                    {TABS.map(x => {
                        const on = tab === x.key;
                        return (
                            <Pressable key={x.key} onPress={() => setTab(x.key)} style={st.tabBtn} hitSlop={4}>
                                <View style={[st.tabIcon, on && st.tabIconOn]}>
                                    <Ionicons name={on ? x.iconOn : x.icon} size={20} color={on ? C.ink : C.muted} />
                                </View>
                                <Text style={[st.tabTxt, on && st.tabTxtOn]} numberOfLines={1}>{t[x.label]}</Text>
                            </Pressable>
                        );
                    })}
                </View>
            </SafeAreaView>
        </GestureHandlerRootView>
    );
}

type TabProps = { data: StudioData; patch: (p: Partial<StudioData>) => void; t: T };

/* ───────────────────────── Home ───────────────────────── */

function HomeTab({ data, patch, t, lang, go }: TabProps & { lang: Lang; go: (tab: Tab) => void }) {
    const w = data.wedding;
    const [editing, setEditing] = useState(false);
    const [vendorRole, setVendorRole] = useState<VendorRole | null>(null);
    const left = daysUntil(w.date);
    const total = data.guests.length;
    const confirmed = data.guests.filter(g => g.status === 'confirmed' || g.status === 'arrived').length;
    const seated = data.guests.filter(g => g.tableId != null).length;
    const pct = total ? Math.round((seated / total) * 100) : 0;
    const vendor = data.vendors.find(v => v.role === vendorRole);

    const tiles: { tab: Tab; icon: IconName; title: string; sub: string }[] = [
        { tab: 'guests', icon: 'people-outline', title: t.tabGuests, sub: `${total} ${t.guestsN}` },
        { tab: 'seating', icon: 'grid-outline', title: t.tabSeating, sub: `${data.tables.length} ${t.tablesN}` },
        { tab: 'program', icon: 'time-outline', title: t.tabProgram, sub: `${data.program.length} ${t.eventsN}` },
        { tab: 'share', icon: 'paper-plane-outline', title: t.tabShare, sub: t.shareSub },
    ];

    return (
        <ScrollView contentContainerStyle={st.page} showsVerticalScrollIndicator={false}>
            <LinearGradient colors={['#FFF9EC', '#F6E7C1', '#EDD59A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={st.hero}>
                <Pressable onPress={() => setEditing(true)} style={st.heroEdit} hitSlop={8}>
                    <Ionicons name="create-outline" size={18} color={C.ink} />
                </Pressable>
                <Text style={st.ornament}>✦  TOY OLSUN  ✦</Text>
                <Text style={st.heroName}>{w.groom}</Text>
                <Text style={st.heroAmp}>&</Text>
                <Text style={st.heroName}>{w.bride}</Text>
                <View style={st.heroLine} />
                <Text style={st.heroDate}>{fmtDate(w.date, lang)}</Text>
                {left == null ? (
                    <Text style={st.heroWarn}>{t.dateInvalid}</Text>
                ) : left > 0 ? (
                    <View style={st.countRow}>
                        <Text style={st.countNum}>{left}</Text>
                        <Text style={st.countLbl}>{t.daysLeft}</Text>
                    </View>
                ) : (
                    <Text style={st.countLbl}>{left === 0 ? t.today : t.passed}</Text>
                )}
                {w.venue ? (
                    <View style={st.heroVenue}>
                        <Ionicons name="location-outline" size={15} color={C.ink2} />
                        <Text style={st.heroVenueTxt} numberOfLines={1}>{w.venue}</Text>
                    </View>
                ) : null}
            </LinearGradient>

            <View style={st.stats}>
                <Stat value={total} label={t.guestsTotal} icon="people-outline" />
                <Stat value={confirmed} label={t.confirmed} icon="checkmark-circle-outline" color={C.green} />
                <Stat value={seated} label={t.seated} icon="grid-outline" color={C.gold} progress={pct} />
            </View>

            <SectionTitle>{t.manage}</SectionTitle>
            <View style={st.tiles}>
                {tiles.map(x => (
                    <Pressable key={x.tab} onPress={() => go(x.tab)} style={({ pressed }) => [st.tile, pressed && { transform: [{ scale: 0.98 }] }]}>
                        <View style={st.tileIcon}><Ionicons name={x.icon} size={20} color={C.gold} /></View>
                        <Text style={st.tileTitle}>{x.title}</Text>
                        <Text style={st.tileSub}>{x.sub}</Text>
                    </Pressable>
                ))}
            </View>

            <SectionTitle>{t.vendors}</SectionTitle>
            <Card style={{ paddingVertical: 4 }}>
                {data.vendors.map((v, i) => (
                    <Pressable key={v.role} onPress={() => setVendorRole(v.role)} style={[st.vRow, i > 0 && st.vRowLine]}>
                        <View style={st.vIcon}><Ionicons name={VENDOR_ICON[v.role]} size={18} color={C.gold} /></View>
                        <View style={{ flex: 1 }}>
                            <Text style={st.vRole}>{t[v.role]}</Text>
                            <Text style={[st.vName, !v.name && { color: C.muted }]} numberOfLines={1}>{v.name || t.addVendor}</Text>
                        </View>
                        <Ionicons name="chevron-forward" size={18} color="#C9BEB1" />
                    </Pressable>
                ))}
            </Card>
            <Text style={st.proto}>{t.proto}</Text>

            <WeddingSheet visible={editing} onClose={() => setEditing(false)} data={data} patch={patch} t={t} />
            <Sheet visible={!!vendorRole} title={vendorRole ? t[vendorRole] : ''} onClose={() => setVendorRole(null)}>
                {vendorRole ? (
                    <VendorForm
                        key={vendorRole}
                        initial={vendor?.name ?? ''}
                        t={t}
                        onSave={name => { patch({ vendors: data.vendors.map(v => (v.role === vendorRole ? { ...v, name } : v)) }); setVendorRole(null); }}
                    />
                ) : null}
            </Sheet>
        </ScrollView>
    );
}

function Stat({ value, label, icon, color = C.ink, progress }: { value: number; label: string; icon: IconName; color?: string; progress?: number }) {
    return (
        <View style={st.stat}>
            <Ionicons name={icon} size={16} color={color} />
            <Text style={st.statVal}>{value}</Text>
            <Text style={st.statLbl} numberOfLines={1}>{label}</Text>
            {progress != null ? (
                <View style={st.bar}><View style={[st.barFill, { width: `${progress}%` }]} /></View>
            ) : null}
        </View>
    );
}

function WeddingSheet({ visible, onClose, data, patch, t }: TabProps & { visible: boolean; onClose: () => void }) {
    const [d, setD] = useState(data.wedding);
    useEffect(() => { if (visible) setD(data.wedding); }, [visible, data.wedding]);
    const valid = daysUntil(d.date) != null && d.groom.trim() && d.bride.trim();
    return (
        <Sheet visible={visible} title={t.editWedding} onClose={onClose}>
            <ScrollView keyboardShouldPersistTaps="handled">
                <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}><Field label={t.groom} value={d.groom} onChangeText={v => setD({ ...d, groom: v })} /></View>
                    <View style={{ flex: 1 }}><Field label={t.bride} value={d.bride} onChangeText={v => setD({ ...d, bride: v })} /></View>
                </View>
                <Field label={t.date} value={d.date} onChangeText={v => setD({ ...d, date: v })} placeholder={t.datePh} keyboardType="numbers-and-punctuation" />
                <Field label={t.venue} value={d.venue} onChangeText={v => setD({ ...d, venue: v })} />
                <Field label={t.address} value={d.address} onChangeText={v => setD({ ...d, address: v })} />
                {!valid ? <Text style={st.err}>{t.fillRequired}</Text> : null}
                <GoldButton label={t.save} icon="checkmark" onPress={() => { if (!valid) return; patch({ wedding: d }); onClose(); }} style={!valid ? { opacity: 0.4 } : undefined} />
            </ScrollView>
        </Sheet>
    );
}

function VendorForm({ initial, t, onSave }: { initial: string; t: T; onSave: (name: string) => void }) {
    const [name, setName] = useState(initial);
    return (
        <View>
            <Field label={t.vendorName} value={name} onChangeText={setName} autoFocus placeholder={t.vendorPh} />
            <View style={st.note}>
                <Ionicons name="sparkles-outline" size={16} color={C.gold} />
                <Text style={st.noteTxt}>{t.vendorNote}</Text>
            </View>
            <GoldButton label={t.save} icon="checkmark" onPress={() => onSave(name.trim())} />
        </View>
    );
}

/* ───────────────────────── Guests ───────────────────────── */

function GuestsTab({ data, patch, t }: TabProps) {
    const [q, setQ] = useState('');
    const [filter, setFilter] = useState<Status | 'all'>('all');
    const [edit, setEdit] = useState<Guest | 'new' | null>(null);
    const tableName = (id?: string) => data.tables.find(x => x.id === id)?.name;

    const counts = useMemo(() => {
        const c: Record<string, number> = { all: data.guests.length };
        for (const s of STATUSES) c[s] = 0;
        for (const g of data.guests) c[g.status] += 1;
        return c;
    }, [data.guests]);
    const list = useMemo(() => {
        const needle = q.trim().toLowerCase();
        return data.guests.filter(g => (filter === 'all' || g.status === filter) && (!needle || g.name.toLowerCase().includes(needle)));
    }, [data.guests, q, filter]);
    const totalPeople = data.guests.reduce((n, g) => n + 1 + g.plus, 0);

    const save = (g: Guest) => {
        const exists = data.guests.some(x => x.id === g.id);
        patch({ guests: exists ? data.guests.map(x => (x.id === g.id ? g : x)) : [...data.guests, g] });
        setEdit(null);
    };
    const remove = (id: string) => { patch({ guests: data.guests.filter(x => x.id !== id) }); setEdit(null); };

    return (
        <View style={{ flex: 1 }}>
            <FlatList
                data={list}
                keyExtractor={g => g.id}
                contentContainerStyle={[st.page, { paddingBottom: 100 }]}
                keyboardShouldPersistTaps="handled"
                initialNumToRender={14}
                ListHeaderComponent={
                    <View>
                        <View style={st.guestHead}>
                            <Text style={st.bigNum}>{data.guests.length}</Text>
                            <Text style={st.guestHeadTxt}>{t.guestsN} · {totalPeople} {t.peopleWithPlus}</Text>
                        </View>
                        <View style={st.search}>
                            <Ionicons name="search" size={18} color={C.muted} />
                            <TextInput value={q} onChangeText={setQ} placeholder={t.search} placeholderTextColor={C.muted} style={st.searchInput} />
                            {q ? <Pressable onPress={() => setQ('')} hitSlop={8}><Ionicons name="close-circle" size={18} color={C.muted} /></Pressable> : null}
                        </View>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 12 }}>
                            <Chip label={t.all} count={counts.all} active={filter === 'all'} onPress={() => setFilter('all')} />
                            {STATUSES.map(s => (
                                <Chip key={s} label={t[`st_${s}`]} count={counts[s]} active={filter === s} color={STATUS_COLOR[s].fg} onPress={() => setFilter(s)} />
                            ))}
                        </ScrollView>
                    </View>
                }
                ListEmptyComponent={<Text style={st.empty}>{t.emptyGuests}</Text>}
                renderItem={({ item: g }) => (
                    <Pressable onPress={() => setEdit(g)} style={({ pressed }) => [st.gRow, pressed && { backgroundColor: C.goldFaint }]}>
                        <Avatar name={g.name} color={SIDE_COLOR[g.side]} />
                        <View style={{ flex: 1 }}>
                            <Text style={st.gName} numberOfLines={1}>{g.name}{g.plus ? <Text style={st.plus}>  +{g.plus}</Text> : null}</Text>
                            <Text style={st.gSub} numberOfLines={1}>
                                {t[`side_${g.side}`]} · {g.tableId ? `${t.table} ${tableName(g.tableId)}, ${t.seat} ${(g.seat ?? 0) + 1}` : t.noSeat}
                            </Text>
                        </View>
                        <View style={[st.pill, { backgroundColor: STATUS_COLOR[g.status].bg }]}>
                            <Text style={[st.pillTxt, { color: STATUS_COLOR[g.status].fg }]}>{t[`st_${g.status}`]}</Text>
                        </View>
                    </Pressable>
                )}
            />
            <Pressable onPress={() => setEdit('new')} style={({ pressed }) => [st.fab, pressed && { transform: [{ scale: 0.96 }] }]}>
                <Ionicons name="person-add-outline" size={18} color="#fff" />
                <Text style={st.fabTxt}>{t.addGuest}</Text>
            </Pressable>

            <Sheet visible={edit != null} title={edit === 'new' ? t.newGuest : t.editGuest} onClose={() => setEdit(null)}>
                {edit != null ? (
                    <GuestForm
                        key={edit === 'new' ? 'new' : edit.id}
                        guest={edit === 'new' ? null : edit}
                        t={t}
                        seatText={edit !== 'new' && edit.tableId ? `${t.table} ${tableName(edit.tableId)}, ${t.seat} ${(edit.seat ?? 0) + 1}` : t.noSeat}
                        onSave={save}
                        onDelete={remove}
                    />
                ) : null}
            </Sheet>
        </View>
    );
}

function GuestForm({ guest, t, seatText, onSave, onDelete }: { guest: Guest | null; t: T; seatText: string; onSave: (g: Guest) => void; onDelete: (id: string) => void }) {
    const [name, setName] = useState(guest?.name ?? '');
    const [side, setSide] = useState<Side>(guest?.side ?? 'common');
    const [status, setStatus] = useState<Status>(guest?.status ?? 'invited');
    const [plus, setPlus] = useState(guest?.plus ?? 0);
    const ok = name.trim().length > 1;
    return (
        <ScrollView keyboardShouldPersistTaps="handled">
            <Field label={t.name} value={name} onChangeText={setName} autoFocus={!guest} placeholder={t.namePh} />
            <Text style={st.lbl}>{t.side}</Text>
            <Segmented options={SIDES.map(k => ({ key: k, label: t[`side_${k}`] }))} value={side} onChange={setSide} />
            <Text style={[st.lbl, { marginTop: 16 }]}>{t.status}</Text>
            <View style={st.wrap}>
                {STATUSES.map(s => <Chip key={s} label={t[`st_${s}`]} active={status === s} color={STATUS_COLOR[s].fg} onPress={() => setStatus(s)} />)}
            </View>
            <View style={st.plusRow}>
                <View style={{ flex: 1 }}>
                    <Text style={st.gName}>{t.plus}</Text>
                    <Text style={st.gSub}>{t.plusHint}</Text>
                </View>
                <Stepper value={plus} onChange={setPlus} />
            </View>
            {guest ? (
                <View style={st.note}>
                    <Ionicons name="grid-outline" size={16} color={C.gold} />
                    <Text style={st.noteTxt}>{seatText}</Text>
                </View>
            ) : null}
            <GoldButton
                label={guest ? t.save : t.addGuest}
                icon="checkmark"
                style={!ok ? { opacity: 0.4 } : undefined}
                onPress={() => { if (ok) onSave({ ...(guest ?? { id: newId() }), name: name.trim(), side, status, plus }); }}
            />
            {guest ? (
                <Pressable onPress={() => onDelete(guest.id)} style={st.danger}>
                    <Ionicons name="trash-outline" size={17} color={C.red} />
                    <Text style={st.dangerTxt}>{t.deleteGuest}</Text>
                </Pressable>
            ) : null}
        </ScrollView>
    );
}

/* ───────────────────────── Program ───────────────────────── */

function ProgramTab({ data, patch, t }: TabProps) {
    const p = data.program;
    const [edit, setEdit] = useState<ProgramItem | 'new' | null>(null);
    const presets = ['p_welcome', 'p_entrance', 'p_singer', 'p_tamada', 'p_dj', 'p_dance', 'p_cake'];
    const move = (i: number, d: number) => {
        const j = i + d;
        if (j < 0 || j >= p.length) return;
        const c = [...p];
        [c[i], c[j]] = [c[j], c[i]];
        patch({ program: c });
    };
    const sortByTime = () => patch({ program: [...p].sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99')) });
    const save = (e: ProgramItem) => {
        patch({ program: p.some(x => x.id === e.id) ? p.map(x => (x.id === e.id ? e : x)) : [...p, e] });
        setEdit(null);
    };

    return (
        <ScrollView contentContainerStyle={st.page} showsVerticalScrollIndicator={false}>
            <Text style={st.lead}>{t.programLead}</Text>
            <Text style={st.lbl}>{t.quickAdd}</Text>
            <View style={st.wrap}>
                {presets.map(k => (
                    <Chip key={k} label={`+ ${t[k]}`} onPress={() => patch({ program: [...p, { id: newId(), time: nextTime(p), title: t[k] }] })} />
                ))}
            </View>

            <SectionTitle action={p.length > 1 ? (
                <Pressable onPress={sortByTime} style={st.linkBtn}><Ionicons name="swap-vertical" size={15} color={C.gold} /><Text style={st.linkTxt}>{t.sortByTime}</Text></Pressable>
            ) : undefined}>{t.tabProgram}</SectionTitle>

            {p.length === 0 ? <Text style={st.empty}>{t.emptyProgram}</Text> : null}
            {p.map((e, i) => (
                <View key={e.id} style={st.tlRow}>
                    <Text style={[st.tlTime, !e.time && { color: C.muted }]}>{e.time || '--:--'}</Text>
                    <View style={st.tlRail}>
                        <View style={st.tlDot} />
                        {i < p.length - 1 ? <View style={st.tlLine} /> : null}
                    </View>
                    <Pressable onPress={() => setEdit(e)} style={({ pressed }) => [st.tlCard, pressed && { backgroundColor: C.goldFaint }]}>
                        <Text style={st.tlTitle} numberOfLines={2}>{e.title || t.untitled}</Text>
                        <View style={st.tlArrows}>
                            <Pressable onPress={() => move(i, -1)} hitSlop={8} disabled={i === 0}><Ionicons name="chevron-up" size={18} color={i === 0 ? '#DDD3C6' : C.muted} /></Pressable>
                            <Pressable onPress={() => move(i, 1)} hitSlop={8} disabled={i === p.length - 1}><Ionicons name="chevron-down" size={18} color={i === p.length - 1 ? '#DDD3C6' : C.muted} /></Pressable>
                        </View>
                    </Pressable>
                </View>
            ))}
            <GoldButton label={t.addEvent} icon="add" outline onPress={() => setEdit('new')} style={{ marginTop: 8 }} />

            <Sheet visible={edit != null} title={edit === 'new' ? t.addEvent : t.editEvent} onClose={() => setEdit(null)}>
                {edit != null ? (
                    <EventForm
                        key={edit === 'new' ? 'new' : edit.id}
                        item={edit === 'new' ? null : edit}
                        t={t}
                        onSave={save}
                        onDelete={id => { patch({ program: p.filter(x => x.id !== id) }); setEdit(null); }}
                    />
                ) : null}
            </Sheet>
        </ScrollView>
    );
}

function EventForm({ item, t, onSave, onDelete }: { item: ProgramItem | null; t: T; onSave: (e: ProgramItem) => void; onDelete: (id: string) => void }) {
    const [time, setTime] = useState(item?.time ?? '');
    const [title, setTitle] = useState(item?.title ?? '');
    const ok = title.trim().length > 0 && (!time || /^([01]?\d|2[0-3]):[0-5]\d$/.test(time.trim()));
    return (
        <View>
            <Field label={t.time} value={time} onChangeText={setTime} placeholder="19:00" keyboardType="numbers-and-punctuation" maxLength={5} />
            <Field label={t.eventTitle} value={title} onChangeText={setTitle} autoFocus={!item} />
            {!ok && title.length > 0 ? <Text style={st.err}>{t.timeFormat}</Text> : null}
            <GoldButton label={t.save} icon="checkmark" style={!ok ? { opacity: 0.4 } : undefined}
                onPress={() => { if (ok) onSave({ id: item?.id ?? newId(), time: time.trim(), title: title.trim() }); }} />
            {item ? (
                <Pressable onPress={() => onDelete(item.id)} style={st.danger}>
                    <Ionicons name="trash-outline" size={17} color={C.red} />
                    <Text style={st.dangerTxt}>{t.deleteEvent}</Text>
                </Pressable>
            ) : null}
        </View>
    );
}

/* ───────────────────────── Share ───────────────────────── */

function ShareTab({ data, patch, t, lang, cloud }: TabProps & { lang: Lang; cloud: boolean }) {
    const w = data.wedding;
    const link = publicLink(w.slug);
    const left = daysUntil(w.date);
    const setW = (k: 'publicOn' | 'showProgram' | 'showVenue', v: boolean) => patch({ wedding: { ...w, [k]: v } });
    const [guestId, setGuestId] = useState<string | null>(data.guests.find(g => g.tableId)?.id ?? data.guests[0]?.id ?? null);
    const guest = data.guests.find(g => g.id === guestId) || null;
    const table = data.tables.find(x => x.id === guest?.tableId);
    const rsvp = (status: Status) => guest && patch({ guests: data.guests.map(g => (g.id === guest.id ? { ...g, status } : g)) });

    const toggles: { k: 'publicOn' | 'showProgram' | 'showVenue'; icon: IconName; label: string; desc: string }[] = [
        { k: 'publicOn', icon: 'globe-outline', label: t.publicOn, desc: t.publicOnD },
        { k: 'showProgram', icon: 'time-outline', label: t.showProgram, desc: t.showProgramD },
        { k: 'showVenue', icon: 'location-outline', label: t.showVenue, desc: t.showVenueD },
    ];

    return (
        <ScrollView contentContainerStyle={st.page} showsVerticalScrollIndicator={false}>
            <Card>
                <Text style={st.lbl}>{t.link}</Text>
                <View style={st.linkBox}>
                    <Ionicons name="link-outline" size={18} color={C.gold} />
                    <Text style={st.linkVal} numberOfLines={1}>{link.replace('https://', '')}</Text>
                </View>
                <GoldButton
                    label={t.share}
                    icon="share-outline"
                    onPress={() => Share.share({ message: `${w.groom} & ${w.bride} — ${fmtDate(w.date, lang)}\n${link}` }).catch(() => {})}
                    style={{ marginTop: 12 }}
                />
                <Text style={[st.hint, cloud && !w.publicOn && { color: C.red }]}>{!cloud ? t.linkNote : w.publicOn ? t.linkLive : t.linkOff}</Text>
            </Card>

            <SectionTitle>{t.privacyTitle}</SectionTitle>
            <Card style={{ paddingVertical: 4 }}>
                {toggles.map((x, i) => (
                    <View key={x.k} style={[st.vRow, i > 0 && st.vRowLine]}>
                        <View style={st.vIcon}><Ionicons name={x.icon} size={18} color={C.gold} /></View>
                        <View style={{ flex: 1 }}>
                            <Text style={st.vName}>{x.label}</Text>
                            <Text style={st.gSub}>{x.desc}</Text>
                        </View>
                        <Switch
                            value={w[x.k]}
                            onValueChange={v => setW(x.k, v)}
                            disabled={x.k !== 'publicOn' && !w.publicOn}
                            trackColor={{ true: C.gold, false: '#DDD5CB' }}
                            thumbColor="#fff"
                        />
                    </View>
                ))}
            </Card>
            <View style={st.note}>
                <Ionicons name="lock-closed-outline" size={16} color={C.gold} />
                <Text style={st.noteTxt}>{t.privacy}</Text>
            </View>

            <SectionTitle>{t.guestSees}</SectionTitle>
            <View style={[st.invite, !w.publicOn && { opacity: 0.45 }]}>
                <Text style={st.ornament}>✦  {t.inviteTop}  ✦</Text>
                <Text style={st.inviteNames}>{w.groom} <Text style={st.inviteAmp}>&</Text> {w.bride}</Text>
                <Text style={st.inviteDate}>{fmtDate(w.date, lang)}</Text>
                {left != null && left > 0 ? <Text style={st.inviteCount}>{left} {t.daysLeft}</Text> : null}
                {w.showVenue && w.venue ? (
                    <Text style={st.inviteVenue}>{w.venue}{w.address ? `\n${w.address}` : ''}</Text>
                ) : null}
                {w.showProgram && data.program.length ? (
                    <View style={st.inviteProg}>
                        {data.program.map(e => (
                            <View key={e.id} style={st.inviteProgRow}>
                                <Text style={st.inviteProgTime}>{e.time || '—'}</Text>
                                <Text style={st.inviteProgTxt} numberOfLines={1}>{e.title}</Text>
                            </View>
                        ))}
                    </View>
                ) : null}
                {!w.publicOn ? <Text style={st.hiddenTag}>{t.hidden}</Text> : null}
            </View>

            <SectionTitle>{t.personal}</SectionTitle>
            <Text style={st.lead}>{t.personalLead}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 12 }}>
                {data.guests.slice(0, 60).map(g => (
                    <Chip key={g.id} label={g.name.split(' ')[0]} active={g.id === guestId} onPress={() => setGuestId(g.id)} />
                ))}
            </ScrollView>
            {guest ? (
                <View style={st.invite}>
                    <Text style={st.inviteDear}>{t.dear} {guest.name},</Text>
                    <Text style={st.inviteBody}>{t.inviteText}</Text>
                    <Text style={st.inviteNamesSm}>{w.groom} & {w.bride} · {fmtDate(w.date, lang)}</Text>
                    <View style={st.seatRow}>
                        <View style={st.seatBox}>
                            <Text style={st.seatBig}>{table ? table.name : '—'}</Text>
                            <Text style={st.seatLbl}>{t.yourTable}</Text>
                        </View>
                        <View style={st.seatBox}>
                            <Text style={st.seatBig}>{guest.seat != null && table ? guest.seat + 1 : '—'}</Text>
                            <Text style={st.seatLbl}>{t.yourSeat}</Text>
                        </View>
                    </View>
                    {!table ? <Text style={st.hint}>{t.notAssigned}</Text> : null}
                    <View style={st.rsvpRow}>
                        <Pressable onPress={() => rsvp('confirmed')} style={[st.rsvp, guest.status === 'confirmed' && { backgroundColor: C.green, borderColor: C.green }]}>
                            <Ionicons name="checkmark" size={17} color={guest.status === 'confirmed' ? '#fff' : C.green} />
                            <Text style={[st.rsvpTxt, { color: guest.status === 'confirmed' ? '#fff' : C.green }]}>{t.rsvpYes}</Text>
                        </Pressable>
                        <Pressable onPress={() => rsvp('declined')} style={[st.rsvp, guest.status === 'declined' && { backgroundColor: C.red, borderColor: C.red }]}>
                            <Ionicons name="close" size={17} color={guest.status === 'declined' ? '#fff' : C.red} />
                            <Text style={[st.rsvpTxt, { color: guest.status === 'declined' ? '#fff' : C.red }]}>{t.rsvpNo}</Text>
                        </Pressable>
                    </View>
                    <Text style={st.hint}>{t.rsvpNote}</Text>
                    {cloud ? (
                        <GoldButton
                            label={guest.token ? t.sendInvite : t.inviteSaving}
                            icon="paper-plane-outline"
                            outline
                            onPress={() => {
                                if (!guest.token) return;
                                Share.share({ message: `${t.dear} ${guest.name}! ${t.inviteText}\n${inviteLink(guest.token)}` }).catch(() => {});
                            }}
                            style={{ marginTop: 14 }}
                        />
                    ) : null}
                </View>
            ) : null}
            <Text style={st.proto}>{cloud ? t.cloudNote : t.proto}</Text>
        </ScrollView>
    );
}

/* ───────────────────────── Styles ───────────────────────── */

const st = StyleSheet.create({
    root: { flex: 1, backgroundColor: C.bg },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
    centerTxt: { fontFamily: F.bodyMedium, fontSize: 15, color: C.ink2, textAlign: 'center', marginTop: 12, lineHeight: 21 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 12 },
    round: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line },
    title: { fontFamily: F.display, fontSize: 26, color: C.ink, lineHeight: 30 },
    subtitle: { fontFamily: F.body, fontSize: 12, color: C.muted },
    savePill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, backgroundColor: '#F1ECE6' },
    saveTxt: { fontFamily: F.bodyMedium, fontSize: 11, color: C.muted },
    langBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
    langTxt: { fontFamily: F.bodyBold, fontSize: 12, color: '#fff', letterSpacing: 0.5 },

    tabBar: { flexDirection: 'row', paddingTop: 8, paddingBottom: 4, backgroundColor: C.card, borderTopWidth: 1, borderColor: C.line },
    tabBtn: { flex: 1, alignItems: 'center', gap: 3 },
    tabIcon: { width: 48, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
    tabIconOn: { backgroundColor: C.goldSoft },
    tabTxt: { fontFamily: F.bodyMedium, fontSize: 10, color: C.muted },
    tabTxtOn: { fontFamily: F.bodySemi, color: C.ink },

    page: { paddingHorizontal: 16, paddingBottom: 40 },
    lead: { fontFamily: F.body, fontSize: 13, color: C.muted, lineHeight: 19, marginBottom: 12 },
    lbl: { fontFamily: F.bodyMedium, fontSize: 12, color: C.muted, marginBottom: 8, letterSpacing: 0.3 },
    hint: { fontFamily: F.body, fontSize: 12, color: C.muted, marginTop: 10, lineHeight: 17 },
    err: { fontFamily: F.bodyMedium, fontSize: 12, color: C.red, marginBottom: 10 },
    empty: { fontFamily: F.body, fontSize: 14, color: C.muted, textAlign: 'center', paddingVertical: 30 },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    proto: { fontFamily: F.body, fontSize: 11, color: C.muted, textAlign: 'center', marginTop: 24, lineHeight: 16 },

    hero: { borderRadius: 28, paddingVertical: 28, paddingHorizontal: 20, alignItems: 'center', ...shadow(2) },
    heroEdit: { position: 'absolute', top: 14, right: 14, width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.85)', alignItems: 'center', justifyContent: 'center' },
    ornament: { fontFamily: F.bodySemi, fontSize: 10, letterSpacing: 3, color: '#A88A45', marginBottom: 12 },
    heroName: { fontFamily: F.display, fontSize: 36, color: C.ink, lineHeight: 40, textAlign: 'center' },
    heroAmp: { fontFamily: F.displayItalic, fontSize: 28, color: '#A88A45', lineHeight: 32 },
    heroLine: { width: 46, height: 1.5, backgroundColor: '#C9A24A', marginVertical: 14, opacity: 0.7 },
    heroDate: { fontFamily: F.bodyMedium, fontSize: 15, color: C.ink2 },
    heroWarn: { fontFamily: F.bodyMedium, fontSize: 13, color: C.red, marginTop: 8 },
    countRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 6 },
    countNum: { fontFamily: F.display, fontSize: 46, color: C.ink, lineHeight: 52 },
    countLbl: { fontFamily: F.bodyMedium, fontSize: 14, color: C.ink2, marginTop: 6 },
    heroVenue: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 10, backgroundColor: 'rgba(255,255,255,0.6)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, maxWidth: '90%' },
    heroVenueTxt: { fontFamily: F.bodyMedium, fontSize: 13, color: C.ink2, flexShrink: 1 },

    stats: { flexDirection: 'row', gap: 10, marginTop: 14 },
    stat: { flex: 1, backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line, paddingVertical: 14, paddingHorizontal: 12, gap: 2, ...shadow(1) },
    statVal: { fontFamily: F.display, fontSize: 30, color: C.ink, lineHeight: 34, marginTop: 4 },
    statLbl: { fontFamily: F.bodyMedium, fontSize: 11, color: C.muted },
    bar: { height: 4, borderRadius: 2, backgroundColor: '#F1ECE4', marginTop: 8, overflow: 'hidden' },
    barFill: { height: 4, borderRadius: 2, backgroundColor: C.gold },

    tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    tile: { width: '48.4%', backgroundColor: C.card, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: C.line, ...shadow(1) },
    tileIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: C.goldFaint, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
    tileTitle: { fontFamily: F.bodySemi, fontSize: 15, color: C.ink },
    tileSub: { fontFamily: F.body, fontSize: 12, color: C.muted, marginTop: 2 },

    vRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
    vRowLine: { borderTopWidth: 1, borderColor: C.line },
    vIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: C.goldFaint, alignItems: 'center', justifyContent: 'center' },
    vRole: { fontFamily: F.body, fontSize: 12, color: C.muted },
    vName: { fontFamily: F.bodySemi, fontSize: 15, color: C.ink },
    note: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: C.goldFaint, borderRadius: 14, padding: 12, marginVertical: 12 },
    noteTxt: { flex: 1, fontFamily: F.body, fontSize: 13, color: C.ink2, lineHeight: 18 },

    guestHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 12 },
    bigNum: { fontFamily: F.display, fontSize: 40, color: C.ink, lineHeight: 44 },
    guestHeadTxt: { fontFamily: F.bodyMedium, fontSize: 13, color: C.muted },
    search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, height: 48 },
    searchInput: { flex: 1, fontFamily: F.body, fontSize: 15, color: C.ink, paddingVertical: 0 },
    gRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 12, marginBottom: 8 },
    gName: { fontFamily: F.bodySemi, fontSize: 15, color: C.ink },
    plus: { fontFamily: F.bodySemi, fontSize: 13, color: C.gold },
    gSub: { fontFamily: F.body, fontSize: 12, color: C.muted, marginTop: 2 },
    pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
    pillTxt: { fontFamily: F.bodySemi, fontSize: 11 },
    fab: { position: 'absolute', right: 16, bottom: 16, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.ink, borderRadius: 999, paddingHorizontal: 18, height: 52, ...shadow(3) },
    fabTxt: { fontFamily: F.bodySemi, fontSize: 15, color: '#fff' },
    plusRow: { flexDirection: 'row', alignItems: 'center', marginTop: 18, marginBottom: 4 },
    danger: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14, marginTop: 6 },
    dangerTxt: { fontFamily: F.bodySemi, fontSize: 14, color: C.red },

    linkBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    linkTxt: { fontFamily: F.bodySemi, fontSize: 13, color: C.gold },
    tlRow: { flexDirection: 'row', alignItems: 'stretch', minHeight: 64 },
    tlTime: { width: 52, fontFamily: F.bodyBold, fontSize: 15, color: C.ink, paddingTop: 16 },
    tlRail: { width: 22, alignItems: 'center' },
    tlDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: C.gold, borderWidth: 3, borderColor: C.goldSoft, marginTop: 19 },
    tlLine: { flex: 1, width: 2, backgroundColor: C.goldSoft, marginTop: 2 },
    tlCard: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 10, marginLeft: 6 },
    tlTitle: { flex: 1, fontFamily: F.bodySemi, fontSize: 15, color: C.ink },
    tlArrows: { gap: 2, marginLeft: 8 },

    linkBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.goldFaint, borderRadius: 14, paddingHorizontal: 14, height: 48 },
    linkVal: { flex: 1, fontFamily: F.bodySemi, fontSize: 15, color: C.ink },
    invite: { backgroundColor: '#FFFCF5', borderRadius: 26, borderWidth: 1.5, borderColor: '#E6D3A6', paddingVertical: 26, paddingHorizontal: 20, alignItems: 'center', ...shadow(2) },
    inviteNames: { fontFamily: F.display, fontSize: 32, color: C.ink, textAlign: 'center', lineHeight: 38 },
    inviteAmp: { fontFamily: F.displayItalic, color: '#A88A45' },
    inviteDate: { fontFamily: F.bodyMedium, fontSize: 15, color: C.ink2, marginTop: 8 },
    inviteCount: { fontFamily: F.bodySemi, fontSize: 12, color: '#A88A45', backgroundColor: C.goldFaint, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, marginTop: 10, overflow: 'hidden' },
    inviteVenue: { fontFamily: F.body, fontSize: 13, color: C.ink2, textAlign: 'center', marginTop: 14, lineHeight: 19 },
    inviteProg: { alignSelf: 'stretch', marginTop: 16, borderTopWidth: 1, borderColor: '#F0E5CC', paddingTop: 12, gap: 6 },
    inviteProgRow: { flexDirection: 'row', gap: 12 },
    inviteProgTime: { width: 48, fontFamily: F.bodyBold, fontSize: 13, color: '#A88A45' },
    inviteProgTxt: { flex: 1, fontFamily: F.body, fontSize: 13, color: C.ink },
    hiddenTag: { position: 'absolute', top: 12, right: 12, fontFamily: F.bodySemi, fontSize: 11, color: C.red, backgroundColor: C.redSoft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
    inviteDear: { fontFamily: F.displayItalic, fontSize: 22, color: C.ink, textAlign: 'center' },
    inviteBody: { fontFamily: F.body, fontSize: 14, color: C.ink2, textAlign: 'center', marginTop: 8, lineHeight: 20 },
    inviteNamesSm: { fontFamily: F.bodySemi, fontSize: 13, color: '#A88A45', marginTop: 10, textAlign: 'center' },
    seatRow: { flexDirection: 'row', gap: 12, marginTop: 18 },
    seatBox: { width: 104, alignItems: 'center', backgroundColor: C.goldFaint, borderRadius: 20, paddingVertical: 14, borderWidth: 1, borderColor: C.goldSoft },
    seatBig: { fontFamily: F.display, fontSize: 38, color: C.ink, lineHeight: 42 },
    seatLbl: { fontFamily: F.bodyMedium, fontSize: 11, color: C.muted },
    rsvpRow: { flexDirection: 'row', gap: 10, marginTop: 18, alignSelf: 'stretch' },
    rsvp: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 14, borderWidth: 1.5, borderColor: C.line, paddingVertical: 13, backgroundColor: C.card },
    rsvpTxt: { fontFamily: F.bodySemi, fontSize: 14 },
});
