import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';
import { supabase } from './supabase';

// Constants.appOwnership is deprecated and no longer reliable on SDK 58.
const isExpoGo = isRunningInExpoGo() || Constants.appOwnership === 'expo';

// On Android, merely IMPORTING expo-notifications throws inside Expo Go
// (remote push was removed there in SDK 53) — this previously crashed the
// entire app on load, since this module sits at the top of the import
// chain for both portals. So the native module is only ever required
// outside that specific combination; everywhere else it behaves as before.
const skipNativeModule = isExpoGo && Platform.OS === 'android';

// Server pushes send `channelId: 'toyolsun'` (Android) and
// `sound: 'toyolsun.wav'` (iOS) so they play the Toy Olsun signature sound.
export const TOYOLSUN_CHANNEL_ID = 'toyolsun';
const TOKEN_KEY = 'toyolsun.pushToken'; // this device's Expo push token, so log-out can release exactly this device

let Notifications = null;
if (!skipNativeModule) {
    Notifications = require('expo-notifications');
    Notifications.setNotificationHandler({
        handleNotification: async () => ({
            shouldPlaySound: true,
            shouldSetBadge: false,
            shouldShowBanner: true,
            shouldShowList: true,
        }),
    });
}

const withTimeout = (promise, ms) => Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve('__timeout__'), ms)),
]);

// Asks for permission and returns an Expo push token that can be sent to
// Expo's push API from a server. On Android in Expo Go this always
// returns a denied/no-token result (see skipNativeModule above — Expo
// removed remote push from Expo Go on Android in SDK 53). On iOS Expo Go
// and on any real dev/production build, a real token is fetched.
// Every native call is time-boxed: some Android/Expo Go combinations have
// been seen to never resolve the permission prompt, which previously froze
// the calling screen indefinitely.
export async function registerForPushNotificationsAsync() {
    if (!Notifications) {
        return { granted: false, token: null };
    }

    // A channel that can't be created (e.g. the custom sound is missing from
    // this binary, as in Expo Go) must never stop push registration.
    if (Platform.OS === 'android') {
        try {
            await withTimeout(
                Notifications.setNotificationChannelAsync('default', {
                    name: 'default',
                    importance: Notifications.AndroidImportance.DEFAULT,
                }),
                5000
            );
        } catch (e) {
            console.warn('Default notification channel not created:', e?.message);
        }
        // Orders and announcements: pops up as a banner and plays the Toy
        // Olsun sound. Android fixes a channel's sound and importance when the
        // channel is first created, so a change here needs a new channel id.
        try {
            await withTimeout(
                Notifications.setNotificationChannelAsync(TOYOLSUN_CHANNEL_ID, {
                    name: 'Toy Olsun',
                    importance: Notifications.AndroidImportance.HIGH,
                    sound: 'toyolsun.wav',
                    vibrationPattern: [0, 250, 150, 250],
                    lightColor: '#D4AF37',
                }),
                5000
            );
        } catch (e) {
            console.warn('Toy Olsun notification channel not created:', e?.message);
        }
    }

    const existing = await withTimeout(Notifications.getPermissionsAsync(), 5000);
    if (existing === '__timeout__') return { granted: false, token: null, timedOut: true };
    let finalStatus = existing.status;

    if (finalStatus !== 'granted') {
        const requested = await withTimeout(Notifications.requestPermissionsAsync(), 15000);
        if (requested === '__timeout__') return { granted: false, token: null, timedOut: true };
        finalStatus = requested.status;
    }
    if (finalStatus !== 'granted') {
        return { granted: false, token: null };
    }

    try {
        const projectId = Constants.expoConfig?.extra?.eas?.projectId;
        const result = await withTimeout(Notifications.getExpoPushTokenAsync({ projectId }), 8000);
        if (result === '__timeout__') return { granted: true, token: null, timedOut: true };
        return { granted: true, token: result.data };
    } catch (e) {
        console.error('Push token registration error:', e);
        return { granted: true, token: null };
    }
}

// The token is bound to whoever is signed in right now (nobody for a guest):
// the database decides that from the session, not from anything sent here.
// Calls run one after another, so a slow earlier registration can never undo
// a later log-out or account switch.
let queue = Promise.resolve();
const inOrder = (job) => {
    const result = queue.then(job);
    queue = result.then(() => {}, (e) => console.warn('Push token job failed:', e?.message ?? e));
    return result;
};

async function saveToken(token) {
    await AsyncStorage.setItem(TOKEN_KEY, token);
    const { error } = await supabase.rpc('register_push_token', { p_token: token, p_platform: Platform.OS });
    if (error) throw error;
}

// Asks for permission and registers this device. Never throws.
// Returns false if it should be tried again later.
export async function syncPushToken() {
    try {
        return await inOrder(async () => {
            const { granted, token, timedOut } = await registerForPushNotificationsAsync();
            if (token) await saveToken(token);
            return !(timedOut || (granted && !token));
        });
    } catch (e) {
        console.warn('Push token not registered:', e?.message ?? e);
        return false;
    }
}

// Releases THIS device from the signed-in account; the token stays for general
// announcements. Call it while still signed in. Never throws.
export async function unregisterPushTokenForUser() {
    try {
        await inOrder(async () => {
            const token = await AsyncStorage.getItem(TOKEN_KEY);
            if (!token) return;
            const { error } = await supabase.rpc('unregister_push_token', { p_token: token });
            if (error) throw error;
        });
    } catch (e) {
        console.warn('Push token not released:', e?.message ?? e);
    }
}

// The operating system can replace the device token at any time.
export function subscribeToPushTokenChanges() {
    if (!Notifications) return () => {};
    const sub = Notifications.addPushTokenListener((devicePushToken) => {
        inOrder(async () => {
            const projectId = Constants.expoConfig?.extra?.eas?.projectId;
            // Passing the new device token avoids asking for it again (which would re-fire this listener).
            const result = await withTimeout(Notifications.getExpoPushTokenAsync({ projectId, devicePushToken }), 8000);
            if (result === '__timeout__' || !result?.data) return;
            if (result.data !== await AsyncStorage.getItem(TOKEN_KEY)) await saveToken(result.data);
        }).catch((e) => console.warn('New push token not saved:', e?.message ?? e));
    });
    return () => sub.remove();
}

// Calls onTap(data) when a notification is tapped: while the app is open, in
// the background, or when the tap is what started the app.
const handledTaps = new Set();
export function subscribeToNotificationTaps(onTap) {
    if (!Notifications || Platform.OS === 'web') return () => {};
    const handle = (response) => {
        const request = response?.notification?.request;
        if (!request || handledTaps.has(request.identifier)) return;
        handledTaps.add(request.identifier);
        onTap(request.content?.data ?? null);
        Notifications.clearLastNotificationResponse?.();
    };
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    Notifications.getLastNotificationResponseAsync()
        .then(handle)
        .catch((e) => console.warn('Launch notification not read:', e?.message ?? e));
    return () => sub.remove();
}

// Reads the CURRENT OS-level permission without prompting. Screens use this
// on mount to show the real state instead of always starting from "not
// enabled" — local UI state (e.g. after a screen remounts on navigation)
// otherwise drifts out of sync with the actual, already-granted permission.
export async function getNotificationPermissionStatus() {
    if (!Notifications) return 'undetermined';
    try {
        const result = await withTimeout(Notifications.getPermissionsAsync(), 5000);
        if (result === '__timeout__') return 'undetermined';
        return result.status;
    } catch (e) {
        console.error('getNotificationPermissionStatus error:', e);
        return 'undetermined';
    }
}

export async function sendLocalTestNotification() {
    if (!Notifications) return;
    await Notifications.scheduleNotificationAsync({
        content: {
            title: 'ToyOlsun',
            body: 'Bildirişlər aktivdir ✅',
        },
        trigger: null,
    });
}
