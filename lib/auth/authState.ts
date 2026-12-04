// Pure auth state machine (no React, no Supabase) so it can be unit-tested.
//
// initializing -> session / profile not known yet: show neutral UI
// guest        -> confirmed: there is no session
// authed       -> session AND role are known
// error        -> session (or its absence) could not be confirmed, or the
//                 profile could not be loaded; retried in the background.
//                 This is NOT "guest" and NOT "partner".

export type Role = 'customer' | 'partner';
export type AuthStatus = 'initializing' | 'guest' | 'authed' | 'error';

export interface Profile {
    id: string;
    role: Role;
    full_name?: string | null;
    phone?: string | null;
}

export interface AuthUser {
    id: string;
    email: string | null;
    provider: string | null;
}

export interface AuthState {
    status: AuthStatus;
    userId: string | null;
    user: AuthUser | null;
    role: Role | null;
    profile: Profile | null;
    // A portal sign-in is in progress: session events are held back until the
    // role is confirmed, so a wrong-role account never shows up in the UI.
    signingIn: boolean;
}

export type AuthAction =
    | { type: 'SESSION'; user: AuthUser }
    | { type: 'NO_SESSION' }
    | { type: 'SESSION_UNKNOWN' }
    | { type: 'PROFILE_LOADED'; userId: string; profile: Profile }
    | { type: 'PROFILE_FAILED'; userId: string }
    | { type: 'SIGN_IN_STARTED' }
    | { type: 'SIGN_IN_FINISHED'; user: AuthUser | null; profile: Profile | null };

export const initialAuthState: AuthState = {
    status: 'initializing',
    userId: null,
    user: null,
    role: null,
    profile: null,
    signingIn: false,
};

const guest: AuthState = { ...initialAuthState, status: 'guest' };

/** What to do after reading the profile of a signed-in person. A role is never
 *  guessed: without a row it is created only from the choice made on the sign-in
 *  screen. A session that has neither (accounts left without a profile by older
 *  builds) is ended, so the person chooses by signing in again. That happens only
 *  when the server has confirmed both the person and the missing row. */
export type MissingProfileStep = 'use' | 'create' | 'verify' | 'signOut';

export function profileStep(input: { hasRow: boolean; hasChoice: boolean; confirmedByServer: boolean }): MissingProfileStep {
    if (input.hasRow) return 'use';
    if (input.hasChoice) return 'create';
    return input.confirmedByServer ? 'signOut' : 'verify';
}

export function isRole(value: unknown): value is Role {
    return value === 'customer' || value === 'partner';
}

function withSession(state: AuthState, user: AuthUser): AuthState {
    // Same person (token refresh, repeated SIGNED_IN, INITIAL_SESSION):
    // nothing visible may change.
    if (state.userId === user.id) {
        const same = state.user?.email === user.email && state.user?.provider === user.provider;
        return same ? state : { ...state, user };
    }
    // A different person: drop everything known about the previous one.
    return { ...initialAuthState, userId: user.id, user };
}

function withProfile(state: AuthState, userId: string, profile: Profile): AuthState {
    if (state.userId !== userId) return state; // stale answer for someone else
    const old = state.profile;
    if (
        state.status === 'authed' && old && old.role === profile.role &&
        old.full_name === profile.full_name && old.phone === profile.phone
    ) return state;
    return { ...state, status: 'authed', role: profile.role, profile };
}

export function authReducer(state: AuthState, action: AuthAction): AuthState {
    switch (action.type) {
        case 'SESSION':
            return state.signingIn ? state : withSession(state, action.user);
        case 'NO_SESSION':
            if (state.signingIn) return state;
            return state.status === 'guest' ? state : guest;
        case 'SESSION_UNKNOWN':
            // Could not read the session (e.g. offline with an expired token).
            // Never downgrade something we already know.
            return state.status === 'initializing' && !state.userId ? { ...state, status: 'error' } : state;
        case 'PROFILE_LOADED':
            return state.signingIn ? state : withProfile(state, action.userId, action.profile);
        case 'PROFILE_FAILED':
            if (state.signingIn || state.userId !== action.userId) return state;
            // A failed background re-check keeps the cabinet as it is.
            return state.status === 'initializing' ? { ...state, status: 'error' } : state;
        case 'SIGN_IN_STARTED':
            return { ...state, signingIn: true };
        case 'SIGN_IN_FINISHED': {
            if (!action.user) return guest;
            const next = withSession({ ...state, signingIn: false }, action.user);
            if (action.profile) return withProfile(next, action.user.id, action.profile);
            return next.status === 'authed' ? next : { ...next, status: 'error' };
        }
    }
}
