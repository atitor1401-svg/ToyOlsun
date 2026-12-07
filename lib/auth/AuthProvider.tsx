// The single source of truth for "who is signed in and with which role".
// Exactly one onAuthStateChange subscription lives here; screens use useAuth().
import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../supabase';
import { subscribeToPushTokenChanges, syncPushToken, unregisterPushTokenForUser } from '../notifications';
import { signOutGoogle } from '../socialAuth';
import { authReducer, initialAuthState, isRole, profileStep, type AuthState, type AuthUser, type Profile, type Role } from './authState';

// What the person chose on the sign-in screen. Kept on the phone until the
// profile is confirmed, so that if writing the profile failed (e.g. network
// lost right after the e-mail code) it is created with the chosen role later.
interface Intent {
    role: Role;
    email?: string;
    userId?: string;
    full_name?: string | null;
    phone?: string | null;
}

const INTENT_KEY = 'toyolsun.auth.intent';
const RETRY_FIRST_MS = 2000;
const RETRY_MAX_MS = 30000;

export interface SignInOptions {
    role: Role;
    email?: string;
    fullName?: string | null;
    phone?: string | null;
    /** The actual Supabase call(s) that create the session. */
    run: () => Promise<{ error: any }>;
}

export type SignInResult =
    | { ok: true; createdProfile: boolean }
    | { ok: false; reason: 'wrongRole' }
    | { ok: false; reason: 'error'; error: any };

type AuthContextValue = AuthState & {
    signInAs: (options: SignInOptions) => Promise<SignInResult>;
    /** Log-out: releases this device's push token while still signed in. */
    signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
    const value = useContext(AuthContext);
    if (!value) throw new Error('useAuth must be used inside AuthProvider');
    return value;
}

const toUser = (session: Session): AuthUser => ({
    id: session.user.id,
    email: session.user.email ?? null,
    provider: (session.user.app_metadata?.provider as string) ?? null,
});

async function readIntent(): Promise<Intent | null> {
    try {
        const raw = await AsyncStorage.getItem(INTENT_KEY);
        const value = raw ? JSON.parse(raw) : null;
        return value && isRole(value.role) ? value : null;
    } catch (e) {
        console.warn('Could not read the sign-in choice:', e);
        return null;
    }
}

async function writeIntent(intent: Intent | null): Promise<void> {
    try {
        if (intent) await AsyncStorage.setItem(INTENT_KEY, JSON.stringify(intent));
        else await AsyncStorage.removeItem(INTENT_KEY);
    } catch (e) {
        console.warn('Could not save the sign-in choice:', e);
    }
}

const intentFor = (intent: Intent | null, user: AuthUser): Intent | null => {
    if (!intent) return null;
    if (intent.userId) return intent.userId === user.id ? intent : null;
    return intent.email && intent.email.toLowerCase() === user.email?.toLowerCase() ? intent : null;
};

type ProfileAnswer =
    | { profile: Profile; created: boolean; expected: Role | null }
    | { profile: null; error: any; endSession?: boolean };

const selectProfile = (userId: string) =>
    supabase.from('profiles').select('id, role, full_name, phone').eq('id', userId).maybeSingle();

async function fetchProfile(user: AuthUser): Promise<ProfileAnswer> {
    try {
        const intent = intentFor(await readIntent(), user);
        let { data, error } = await selectProfile(user.id);
        if (error) return { profile: null, error };
        let created = false;
        let step = profileStep({ hasRow: !!data, hasChoice: !!intent, confirmedByServer: false });
        if (step === 'verify') {
            // An empty answer alone is not proof: ask the server who this is,
            // then read again with that confirmed session.
            const check = await supabase.auth.getUser();
            if (check.error || check.data.user?.id !== user.id) return { profile: null, error: check.error ?? new Error('session_unverified') };
            ({ data, error } = await selectProfile(user.id));
            if (error) return { profile: null, error };
            step = profileStep({ hasRow: !!data, hasChoice: false, confirmedByServer: true });
            if (step === 'signOut') return { profile: null, error: new Error('profile_missing'), endSession: true };
        }
        if (step === 'create' && intent) {
            // No profile: create it only with a role the person actually chose.
            // Insert only if absent; never overwrite an existing role (P0-1).
            const insert = await supabase.from('profiles').upsert({
                id: user.id,
                role: intent.role,
                ...(intent.full_name ? { full_name: intent.full_name } : {}),
                ...(intent.phone ? { phone: intent.phone } : {}),
            }, { onConflict: 'id', ignoreDuplicates: true });
            if (insert.error) return { profile: null, error: insert.error };
            ({ data, error } = await selectProfile(user.id));
            if (error || !data) return { profile: null, error: error ?? new Error('profile_missing') };
            created = true;
        }
        if (!data) return { profile: null, error: new Error('profile_missing') };
        if (!isRole(data.role)) return { profile: null, error: new Error('profile_role_invalid') };
        return { profile: data as Profile, created, expected: intent?.role ?? null };
    } catch (error) {
        return { profile: null, error };
    }
}

// One profile request per user at a time: callers share the running one.
const running = new Map<string, Promise<ProfileAnswer>>();
function loadProfile(user: AuthUser): Promise<ProfileAnswer> {
    let request = running.get(user.id);
    if (!request) {
        request = fetchProfile(user).finally(() => running.delete(user.id));
        running.set(user.id, request);
    }
    return request;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [state, dispatch] = useReducer(authReducer, initialAuthState);
    const [recheck, setRecheck] = useState(0); // asks for a silent profile re-check
    const [retry, setRetry] = useState(0);     // number of failed attempts in 'error'
    const signingIn = useRef(false);

    // Reads the stored session. A read error is "unknown", never "guest".
    const readSession = useCallback(async () => {
        const { data, error } = await supabase.auth.getSession();
        if (data.session) dispatch({ type: 'SESSION', user: toUser(data.session) });
        else if (error) {
            console.warn('Session could not be read:', error.message);
            dispatch({ type: 'SESSION_UNKNOWN' });
        } else dispatch({ type: 'NO_SESSION' });
    }, []);

    useEffect(() => {
        // The callback must stay synchronous and must not call Supabase itself
        // (supabase-js holds a lock while it runs); it only updates state.
        const { data } = supabase.auth.onAuthStateChange((event, session) => {
            if (signingIn.current) return;
            if (session) {
                dispatch({ type: 'SESSION', user: toUser(session) });
                if (event !== 'INITIAL_SESSION') setRecheck(n => n + 1);
            } else if (event === 'SIGNED_OUT') {
                dispatch({ type: 'NO_SESSION' });
            }
        });
        readSession();
        return () => data.subscription.unsubscribe();
    }, [readSession]);

    const { userId, user, status } = state;

    // The server may have ended this session (account deleted, password reset,
    // signed out everywhere). Reading data still works until the token expires,
    // so ask: on a missing session supabase-js signs this phone out.
    useEffect(() => {
        if (status !== 'authed') return;
        const verify = () => {
            supabase.auth.getUser()
                .then(({ error }) => { if (error) console.warn('Session check:', error.message); })
                .catch(e => console.warn('Session check:', e));
        };
        verify();
        const sub = AppState.addEventListener('change', s => { if (s === 'active') verify(); });
        return () => sub.remove();
    }, [status, userId]);
    // Latest values for callbacks that must not be re-created on every change.
    const userRef = useRef(user);
    const profileRef = useRef(state.profile);
    useEffect(() => { userRef.current = user; profileRef.current = state.profile; });
    const justLoaded = useRef<string | null>(null); // profile fetched during sign-in

    // Loads (or silently re-checks) the profile of the current user.
    useEffect(() => {
        const current = userRef.current;
        if (!userId || !current || signingIn.current) return;
        if (justLoaded.current === userId) { justLoaded.current = null; return; }
        let alive = true;
        loadProfile(current).then(async answer => {
            if (!alive) return;
            if (!answer.profile) {
                if (answer.endSession) {
                    console.warn('Signed in without a profile: signing out so the role can be chosen again');
                    const { error } = await supabase.auth.signOut({ scope: 'local' });
                    if (!error) return;
                    console.warn('Sign-out:', error.message);
                }
                console.warn('Profile not loaded:', answer.error?.message ?? answer.error);
                dispatch({ type: 'PROFILE_FAILED', userId });
                return;
            }
            // A sign-in that could not be verified at the time and turns out to
            // be for the other kind of account is undone before showing anything.
            if (answer.expected && answer.expected !== answer.profile.role) {
                await writeIntent(null);
                await supabase.auth.signOut({ scope: 'local' });
                return;
            }
            if (answer.expected) await writeIntent(null);
            if (alive) dispatch({ type: 'PROFILE_LOADED', userId, profile: answer.profile });
        });
        return () => { alive = false; };
    }, [userId, recheck, retry]);

    // Background retry with growing pauses while in 'error'; coming back to
    // the app retries at once.
    const retryNow = useCallback(() => {
        if (!userRef.current) readSession();
        setRetry(n => n + 1);
    }, [readSession]);

    useEffect(() => {
        if (status !== 'error') return;
        const timer = setTimeout(retryNow, Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** Math.min(retry, 4)));
        const sub = AppState.addEventListener('change', s => { if (s === 'active') retryNow(); });
        return () => { clearTimeout(timer); sub.remove(); };
    }, [status, retry, retryNow]);

    const signInAs = useCallback(async ({ role, email, fullName, phone, run }: SignInOptions): Promise<SignInResult> => {
        signingIn.current = true;
        dispatch({ type: 'SIGN_IN_STARTED' });
        let user: AuthUser | null = null;
        let profile: Profile | null = null;
        try {
            const intent: Intent = { role, email, full_name: fullName, phone };
            const before = (await supabase.auth.getSession()).data.session?.access_token;
            await writeIntent(intent);
            let failure: any = null;
            try {
                failure = (await run()).error;
            } catch (e) {
                failure = e;
            }
            const { data } = await supabase.auth.getSession();
            if (!data.session || (failure && data.session.access_token === before)) {
                // Nothing new was signed in: leave things as they were.
                await writeIntent(null);
                user = data.session ? toUser(data.session) : null;
                profile = user && profileRef.current?.id === user.id ? profileRef.current : null;
                return { ok: false, reason: 'error', error: failure };
            }
            user = toUser(data.session);
            await writeIntent({ ...intent, userId: user.id });
            const answer = await loadProfile(user);
            let created = false;
            if (answer.profile) {
                await writeIntent(null);
                if (answer.profile.role !== role) {
                    // Wrong portal: leave before anything is shown or loaded.
                    await supabase.auth.signOut({ scope: 'local' });
                    user = null;
                    return { ok: false, reason: 'wrongRole' };
                }
                profile = answer.profile;
                created = answer.created;
            } else {
                // Signed in, profile not confirmed: 'error' state, retried in the
                // background with the chosen role remembered.
                console.warn('Profile not loaded after sign-in:', answer.error?.message ?? answer.error);
            }
            return failure ? { ok: false, reason: 'error', error: failure } : { ok: true, createdProfile: created };
        } catch (error) {
            return { ok: false, reason: 'error', error };
        } finally {
            signingIn.current = false;
            if (user && profile && userRef.current?.id !== user.id) justLoaded.current = user.id;
            dispatch({ type: 'SIGN_IN_FINISHED', user, profile });
        }
    }, []);

    // The one place that links this device to the account: on start and on
    // every change of person (signed in, switched, signed out, deleted).
    const pushOwner = status === 'authed' ? userId : status === 'guest' ? null : undefined;
    const pushPending = useRef(false);
    useEffect(() => {
        if (pushOwner === undefined) return; // not known yet
        let alive = true;
        const sync = () => syncPushToken().then(ok => { if (alive) pushPending.current = !ok; });
        sync();
        const unsubscribeToken = subscribeToPushTokenChanges();
        const appState = AppState.addEventListener('change', s => { if (s === 'active' && pushPending.current) sync(); });
        return () => { alive = false; unsubscribeToken(); appState.remove(); };
    }, [pushOwner]);

    const signOut = useCallback(async () => {
        await unregisterPushTokenForUser();
        // Only this phone: the same account stays signed in on other phones.
        const { error } = await supabase.auth.signOut({ scope: 'local' });
        if (error) console.warn('Sign-out:', error.message);
        await signOutGoogle();
    }, []);

    const value = useMemo(() => ({ ...state, signInAs, signOut }), [state, signInAs, signOut]);
    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
