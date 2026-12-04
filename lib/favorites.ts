// Saved ("favourite") services.
// Always kept on the phone (AsyncStorage) so they work without an account.
// When a user is signed in they are also stored in public.favorites, so they
// follow the user to a new phone. On sign-in the phone list and the account
// list are merged (nothing is ever lost), then kept in step.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';
import { logServiceEvent } from './serviceEvents';
import { useAuth } from './auth/AuthProvider';
import { createFavoritesStore } from './favoritesStore';

const KEY = 'toyolsun.favorites';
const OWNER_KEY = 'toyolsun.favorites.owner'; // whose account list the phone copy holds

async function readLocal(): Promise<string[]> {
    try {
        const raw = await AsyncStorage.getItem(KEY);
        const v = raw ? JSON.parse(raw) : [];
        return Array.isArray(v) ? v.map(String) : [];
    } catch {
        return [];
    }
}

function writeLocal(ids: string[]) {
    return AsyncStorage.setItem(KEY, JSON.stringify(ids)).catch(e => console.warn('Favourites not saved on the phone:', e));
}

// Merge phone + account lists and upload whatever the account is missing.
async function syncWithAccount(userId: string, local: string[]): Promise<string[]> {
    const { data, error } = await supabase.from('favorites').select('service_id').eq('user_id', userId);
    if (error) return local;
    const remote = (data || []).map(r => String(r.service_id));
    const missing = local.filter(id => !remote.includes(id));
    if (missing.length) {
        await supabase
            .from('favorites')
            .upsert(missing.map(id => ({ user_id: userId, service_id: Number(id) })), { onConflict: 'user_id,service_id', ignoreDuplicates: true });
    }
    // Keep the phone's order first, then anything only the account had.
    return [...local, ...remote.filter(id => !local.includes(id))];
}

// One list for the whole app.
const store = createFavoritesStore({
    save: ids => { writeLocal(ids); },
    send: async (userId, id, on) => {
        const { error } = on
            ? await supabase.from('favorites').upsert({ user_id: userId, service_id: Number(id) }, { onConflict: 'user_id,service_id', ignoreDuplicates: true })
            : await supabase.from('favorites').delete().eq('user_id', userId).eq('service_id', Number(id));
        if (error) throw error;
    },
    added: id => { logServiceEvent(id, 'favorite'); },
    failed: error => {
        console.warn('Favourite not saved:', error);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    },
});

export function useFavorites() {
    const ids = useSyncExternalStore(store.subscribe, store.get, store.get);
    const { status, userId } = useAuth();
    const accountId = status === 'authed' ? userId : null;
    // Until the session is confirmed we don't know that someone has left.
    const personKnown = userId !== null || status === 'guest';

    useEffect(() => {
        let alive = true;
        store.setUser(accountId);

        const load = async () => {
            const owner = await AsyncStorage.getItem(OWNER_KEY);
            if (personKnown && owner && owner !== userId) {
                // Signed out or another account: the list is safe in the old
                // account; the next person must not inherit it.
                await writeLocal([]);
                await AsyncStorage.removeItem(OWNER_KEY);
                if (alive) store.replace([]);
            }
            const local = await readLocal();
            if (!alive) return;
            store.replace(local);
            if (!accountId) return;
            await AsyncStorage.setItem(OWNER_KEY, accountId);
            const merged = await syncWithAccount(accountId, local);
            if (!alive) return;
            store.replace(merged);
            writeLocal(store.get());
        };

        load().catch(e => console.warn('Favourites not loaded:', e));
        return () => { alive = false; };
    }, [userId, accountId, personKnown]);

    const toggle = useCallback((id: string | number) => { store.toggle(String(id)); }, []);
    const set = useMemo(() => new Set(ids), [ids]);
    const isFavorite = useCallback((id: string | number) => set.has(String(id)), [set]);

    return { ids, toggle, isFavorite };
}
