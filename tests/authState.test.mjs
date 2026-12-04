// Unit tests of the auth state machine. Run: node --test tests/
// (Node 22.18+ / 24 reads the TypeScript file directly; no extra packages.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authReducer, initialAuthState, profileStep } from '../lib/auth/authState.ts';

const A = { id: 'a', email: 'a@x.az', provider: 'email' };
const B = { id: 'b', email: 'b@x.az', provider: 'google' };
const profile = (id, role) => ({ id, role, full_name: 'N', phone: null });
const run = (...actions) => actions.reduce(authReducer, initialAuthState);
const authedA = () => run({ type: 'SESSION', user: A }, { type: 'PROFILE_LOADED', userId: 'a', profile: profile('a', 'customer') });

test('starts initializing; a session alone is still initializing', () => {
    assert.equal(initialAuthState.status, 'initializing');
    assert.equal(run({ type: 'SESSION', user: A }).status, 'initializing');
});

test('guest only after a confirmed missing session', () => {
    assert.equal(run({ type: 'NO_SESSION' }).status, 'guest');
    assert.equal(run({ type: 'SESSION_UNKNOWN' }).status, 'error');
});

test('authed once the profile is loaded', () => {
    const s = authedA();
    assert.equal(s.status, 'authed');
    assert.equal(s.role, 'customer');
});

test('profile failure is error, not guest and not partner', () => {
    const s = run({ type: 'SESSION', user: A }, { type: 'PROFILE_FAILED', userId: 'a' });
    assert.equal(s.status, 'error');
    assert.equal(s.role, null);
    const recovered = authReducer(s, { type: 'PROFILE_LOADED', userId: 'a', profile: profile('a', 'partner') });
    assert.equal(recovered.status, 'authed');
});

test('20 cycles of repeated session events and re-checks change nothing', () => {
    const start = authedA();
    let s = start;
    for (let i = 0; i < 20; i++) {
        s = authReducer(s, { type: 'SESSION', user: { ...A } });
        s = authReducer(s, { type: 'SESSION_UNKNOWN' });
        s = authReducer(s, { type: 'PROFILE_FAILED', userId: 'a' });
        s = authReducer(s, { type: 'PROFILE_LOADED', userId: 'a', profile: profile('a', 'customer') });
        assert.equal(s, start); // the very same object: no re-render, no flicker
    }
});

test('another user goes through initializing with nothing left over', () => {
    const s = authReducer(authedA(), { type: 'SESSION', user: B });
    assert.equal(s.status, 'initializing');
    assert.equal(s.userId, 'b');
    assert.equal(s.role, null);
    assert.equal(s.profile, null);
});

test('a late answer for the previous user is ignored', () => {
    const s = authReducer(authedA(), { type: 'SESSION', user: B });
    assert.equal(authReducer(s, { type: 'PROFILE_LOADED', userId: 'a', profile: profile('a', 'partner') }), s);
    assert.equal(authReducer(s, { type: 'PROFILE_FAILED', userId: 'a' }), s);
});

test('wrong role at sign-in never becomes visible', () => {
    let s = run({ type: 'NO_SESSION' }, { type: 'SIGN_IN_STARTED' });
    s = authReducer(s, { type: 'SESSION', user: A });
    assert.equal(s.status, 'guest');
    assert.equal(s.userId, null);
    s = authReducer(s, { type: 'SIGN_IN_FINISHED', user: null, profile: null });
    assert.equal(s.status, 'guest');
    assert.equal(s.signingIn, false);
});

test('successful sign-in goes straight from guest to authed', () => {
    const s = run({ type: 'NO_SESSION' }, { type: 'SIGN_IN_STARTED' }, { type: 'SIGN_IN_FINISHED', user: A, profile: profile('a', 'partner') });
    assert.equal(s.status, 'authed');
    assert.equal(s.role, 'partner');
});

test('sign-in whose profile could not be loaded ends in error', () => {
    const s = run({ type: 'NO_SESSION' }, { type: 'SIGN_IN_STARTED' }, { type: 'SIGN_IN_FINISHED', user: A, profile: null });
    assert.equal(s.status, 'error');
    assert.equal(s.userId, 'a');
});

test('a missing profile is created only from a choice, never guessed', () => {
    const step = (hasRow, hasChoice, confirmedByServer) => profileStep({ hasRow, hasChoice, confirmedByServer });
    assert.equal(step(true, false, false), 'use');
    assert.equal(step(false, true, false), 'create');
    assert.equal(step(false, false, false), 'verify'); // an empty answer is not proof
    assert.equal(step(false, false, true), 'signOut');
    assert.equal(step(true, false, true), 'use');
});

test('sign-out leads to guest', () => {
    const s = authReducer(authedA(), { type: 'NO_SESSION' });
    assert.equal(s.status, 'guest');
    assert.equal(s.userId, null);
});
