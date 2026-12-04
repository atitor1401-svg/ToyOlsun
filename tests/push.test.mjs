// Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePushData, routeFor } from '../lib/pushRoute.ts';
import { buildMessages, chunk, nextState, readReceipt, readTickets, MAX_ATTEMPTS } from '../supabase/functions/push-worker/logic.ts';

test('push data carries only type and id', () => {
    const [m] = buildMessages({ id: 1, type: 'message', payload: { id: 7, name: 'x' }, title: 't', body: 'b', attempts: 1 }, ['T']);
    assert.deepEqual(m.data, { type: 'message', id: 7 });
    assert.equal(m.channelId, 'toyolsun');
});

test('batches of 100', () => {
    assert.deepEqual(chunk(Array.from({ length: 250 }, (_, i) => i)).map(c => c.length), [100, 100, 50]);
});

test('tickets: ok, dead device, temporary and permanent errors', () => {
    const r = readTickets(['a', 'b', 'c'], 200, { data: [
        { status: 'ok', id: 'x' },
        { status: 'error', details: { error: 'DeviceNotRegistered' } },
        { status: 'error', details: { error: 'MessageRateExceeded' } },
    ] });
    assert.deepEqual(r.map(o => [o.status, o.deactivate]), [['ticketed', false], ['error', true], ['retry', false]]);
    for (const status of [0, 429, 503]) assert.equal(readTickets(['a'], status, null)[0].status, 'retry');
    assert.equal(readTickets(['a'], 400, null)[0].status, 'error');
});

test('receipts', () => {
    assert.equal(readReceipt('a', undefined), null);
    assert.equal(readReceipt('a', { status: 'ok' }).status, 'delivered');
    assert.equal(readReceipt('a', { status: 'error', details: { error: 'DeviceNotRegistered' } }).deactivate, true);
});

test('retry waits longer each time, then gives up', () => {
    const wait = n => Date.parse(nextState(n, true, 0).next_attempt_at);
    assert.deepEqual([1, 2, 3].map(wait), [30000, 60000, 120000]);
    assert.equal(nextState(MAX_ATTEMPTS, true).status, 'failed');
    assert.equal(nextState(1, false).status, 'sent');
});

test('routing: right role only, with a server check', () => {
    const msg = routeFor({ type: 'message', id: 5 }, 'u', 'partner');
    assert.equal(msg.tab, 'messages');
    assert.deepEqual(msg.check.match, { id: 5, partner_id: 'u' });
    assert.equal(routeFor({ type: 'order', id: 5 }, 'u', 'customer'), null);
    assert.equal(routeFor({ type: 'offer', id: 5 }, 'u', 'customer').tab, 'requests');
    assert.equal(routeFor({ type: 'offer', id: 5 }, null, null), null);
    assert.deepEqual(routeFor({ type: 'service', id: 3 }, null, null), { kind: 'service', id: 3 });
    assert.equal(routeFor({ type: 'announcement', id: null }, 'u', 'partner'), null);
});

test('bad push data is ignored', () => {
    assert.equal(parsePushData(null), null);
    assert.equal(parsePushData({ id: 1 }), null);
    assert.deepEqual(parsePushData({ type: 'order', id: '12' }), { type: 'order', id: 12 });
    assert.deepEqual(parsePushData({ type: 'order', id: 'abc' }), { type: 'order', id: null });
});
