// Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createResource, retryDelay } from '../lib/resource.ts';

function controlled(staleMs = 1000) {
    const calls = [];
    let time = 100000;
    const resource = createResource(() => new Promise((resolve, reject) => calls.push({ resolve, reject })), staleMs, () => time);
    return { resource, calls, wait: ms => { time += ms; } };
}

test('fresh data is not loaded twice, stale data is', async () => {
    const { resource, calls, wait } = controlled();
    const first = resource.refresh();
    assert.equal(resource.refresh(), first); // shared while running
    calls[0].resolve('a'); await first;
    await resource.refresh();
    assert.equal(calls.length, 1);
    wait(2000); resource.refresh();
    assert.equal(calls.length, 2);
});

test('an older answer never overwrites a newer one', async () => {
    const { resource, calls } = controlled();
    const old = resource.refresh();
    const fresh = resource.refresh(true);
    calls[1].resolve('new'); await fresh;
    calls[0].resolve('old'); await old;
    assert.equal(resource.get().data, 'new');
    assert.equal(resource.get().loading, false);
});

test('a failure keeps the old data and allows another attempt', async () => {
    const { resource, calls } = controlled();
    const a = resource.refresh(); calls[0].resolve(1); await a;
    const b = resource.refresh(true); calls[1].reject(new Error('offline')); await b;
    assert.equal(resource.get().data, 1);
    assert.ok(resource.get().error);
    resource.refresh();
    assert.equal(calls.length, 3);
});

test('invalidate reloads for watchers; patch changes in place', async () => {
    const { resource, calls } = controlled();
    const a = resource.refresh(); calls[0].resolve([1]); await a;
    resource.invalidate();
    assert.equal(calls.length, 1); // nobody watching
    resource.subscribe(() => {});
    resource.invalidate();
    assert.equal(calls.length, 2);
    resource.patch(d => [...d, 2]);
    assert.deepEqual(resource.get().data, [1, 2]);
});

test('retry pauses grow and stay bounded', () => {
    assert.deepEqual([1, 2, 3, 10].map(retryDelay), [3000, 6000, 12000, 30000]);
});
