// Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyFor, newKey, partnerActions } from '../lib/requestModel.ts';

test('partner actions follow the envelope status', () => {
    assert.deepEqual(partnerActions('pending', null), ['accept', 'counter', 'reject']);
    assert.deepEqual(partnerActions('counter_offer', 'offered'), ['counter', 'withdraw']);
    assert.deepEqual(partnerActions('accepted', 'offered'), ['withdraw']);
    assert.deepEqual(partnerActions('counter_offer', 'accepted'), []);
    assert.deepEqual(partnerActions('accepted', 'declined'), []);
    assert.deepEqual(partnerActions('rejected', null), []);
});

test('keys are version 4 UUIDs', () => {
    const shape = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    for (const r of [() => 0, () => 0.999999, Math.random]) assert.match(newKey(r), shape);
});

test('same form keeps its key, a changed form gets a new one', () => {
    const first = keyFor(null, { items: [1] });
    assert.equal(keyFor(first, { items: [1] }), first);
    assert.notEqual(keyFor(first, { items: [2] }).key, first.key);
});
