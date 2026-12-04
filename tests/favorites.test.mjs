// Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFavoritesStore } from '../lib/favoritesStore.ts';

function setup({ fail = () => false, user = 'u' } = {}) {
    const log = { saved: [], sent: [], added: [], failed: 0, server: new Set(), running: 0, maxRunning: 0 };
    const store = createFavoritesStore({
        save: ids => log.saved.push([...ids]),
        send: async (who, id, on) => {
            log.running++; log.maxRunning = Math.max(log.maxRunning, log.running);
            await new Promise(r => setImmediate(r));
            log.running--;
            log.sent.push([who, id, on]);
            if (fail(id, on)) throw new Error('refused');
            if (on) log.server.add(id); else log.server.delete(id);
        },
        added: id => log.added.push(id),
        failed: () => log.failed++,
    });
    store.setUser(user);
    return { store, log };
}
const settle = () => new Promise(r => setTimeout(r, 20));

test('a tap shows at once and reaches the server', async () => {
    const { store, log } = setup();
    const p = store.toggle('1');
    assert.deepEqual(store.get(), ['1']);
    await p;
    assert.deepEqual([...log.server], ['1']);
    assert.deepEqual(log.added, ['1']);
});

test('20 quick taps end consistent, one request at a time', async () => {
    for (const taps of [20, 21]) {
        const { store, log } = setup();
        for (let i = 0; i < taps; i++) store.toggle('7');
        await settle();
        assert.equal(store.get().includes('7'), taps % 2 === 1);
        assert.equal(log.server.has('7'), taps % 2 === 1);
        assert.equal(log.maxRunning, 1);
        assert.ok(log.sent.length <= 2);
    }
});

test('a refused request is rolled back and reported', async () => {
    const { store, log } = setup({ fail: id => id === '2' });
    store.toggle('1');
    store.toggle('2');
    await settle();
    assert.deepEqual(store.get(), ['1']);
    assert.equal(log.failed, 1);
    assert.deepEqual(log.saved.at(-1), ['1']);
});

test('guests keep the list on the phone only', async () => {
    const { store, log } = setup({ user: null });
    await store.toggle('3');
    assert.deepEqual(store.get(), ['3']);
    assert.equal(log.sent.length, 0);
});

test('a merged account list does not undo a tap still on its way', async () => {
    const { store, log } = setup();
    store.toggle('5');
    store.replace(['9']);
    assert.deepEqual(store.get(), ['5', '9']);
    await settle();
    assert.ok(log.server.has('5'));
});

test('changing the person ignores the previous one\'s late answers', async () => {
    const { store, log } = setup({ fail: () => true });
    store.toggle('4');
    store.setUser('other');
    store.replace(['8']);
    await settle();
    assert.deepEqual(store.get(), ['8']);
    assert.equal(log.failed, 0);
});

test('listeners hear about changes and can leave', () => {
    const { store } = setup({ user: null });
    let n = 0;
    const leave = store.subscribe(() => n++);
    store.toggle('1'); leave(); store.toggle('1');
    assert.equal(n, 1);
});
