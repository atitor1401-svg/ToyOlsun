// Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAcceptableCover, isLegacyCoverUrl, thumbKeyFor, MAX_THUMB_BYTES } from '../supabase/functions/_shared/videoRules.ts';

const jpeg = { status: 206, contentType: 'image/jpeg', contentRange: 'bytes 0-2/5000', contentLength: '3', bytes: new Uint8Array([0xff, 0xd8, 0xff]) };

test('the server names the cover after the video', () => {
    assert.equal(thumbKeyFor('videos/311/103b60dc-dffe.mp4'), 'thumbs/311/103b60dc-dffe.jpg');
    for (const bad of ['videos/311/../x.mp4', 'other/1/a.mp4', 'videos/x/a.mp4', 'videos/1/a.exe']) assert.equal(thumbKeyFor(bad), null);
});

test('only a real, small JPEG is a cover', () => {
    assert.ok(isAcceptableCover(jpeg));
    for (const bad of [{ status: 404 }, { contentType: 'text/html' }, { bytes: new Uint8Array([0x3c, 0x68, 0x74]) },
        { contentRange: `bytes 0-2/${MAX_THUMB_BYTES + 1}` }, { contentRange: null, contentLength: '0' }]) {
        assert.equal(isAcceptableCover({ ...jpeg, ...bad }), false);
    }
});

test('an address from an old build is accepted only in its own place', () => {
    const base = 'https://p.supabase.co';
    const ok = `${base}/storage/v1/object/public/images/partners/video-thumb/7-123.jpg`;
    assert.ok(isLegacyCoverUrl(ok, base, 7));
    for (const bad of [ok.replace('7-', '8-'), 'https://evil.example/a.jpg', `${ok}?x=1`, `${base}/storage/v1/object/public/images/partners/video-thumb/7-1/../x.jpg`, null]) {
        assert.equal(isLegacyCoverUrl(bad, base, 7), false);
    }
});
