// Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { purgeBodies, purgeError } from '../supabase/functions/_shared/cdnPurgeLogic.ts';

test('exact addresses and prefixes for our media only', () => {
    const bodies = purgeBodies(['videos/3/a-1.mp4', 'thumbs/3/a-1.jpg', 'videos/3/a-1.mp4', '../x', '', 'videos/', 'partners/a.jpg']);
    assert.deepEqual(bodies, [
        { files: ['https://cdn.toyolsun.world/videos/3/a-1.mp4', 'https://cdn.toyolsun.world/thumbs/3/a-1.jpg'] },
        { prefixes: ['cdn.toyolsun.world/videos/3/a-1.mp4', 'cdn.toyolsun.world/thumbs/3/a-1.jpg'] },
    ]);
});

test('nothing to purge sends nothing (never "purge everything")', () => {
    assert.deepEqual(purgeBodies([]), []);
    assert.deepEqual(purgeBodies(['https://evil.example/x', '*']), []);
});

test('no file is left out when there are many', () => {
    const keys = Array.from({ length: 250 }, (_, i) => `videos/1/v${i}.mp4`);
    const files = purgeBodies(keys).filter(b => b.files);
    assert.deepEqual(files.map(b => b.files.length), [100, 100, 50]);
});

test('only an explicit success counts', () => {
    assert.equal(purgeError(200, { success: true }), null);
    assert.match(purgeError(200, { success: false, errors: [{ code: 1012 }] }), /1012/);
    assert.match(purgeError(403, null), /403/);
});
