import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileAfterAnchor, buildRevalidateCursor, reconcileHead, toFingerprint, trimUnconfirmedTail } from './revalidateDiff.js';

const song = (id, name = 'n' + id) => ({ id: String(id), name, platform: 'netease' });

test('new items land right after the anchor, not at the tail', () => {
    const base = [song(1), song(2), song(3)];
    const seen = base.map(toFingerprint);   // 锚点是最后一条 3
    const raw = [song(9), song(10)];        // 服务端给的锚点之后的页
    const out = reconcileAfterAnchor(base, seen, raw, 'netease');
    assert.deepEqual(out.songs.map(s => s.id), ['1', '2', '3', '9', '10']);
    assert.equal(out.added, 2);
});

test('overlapping anchor row is not duplicated', () => {
    const base = [song(1), song(2)];
    const seen = base.map(toFingerprint);
    const raw = [song(2), song(7)];         // 服务端把锚点自己也带了回来
    const out = reconcileAfterAnchor(base, seen, raw, 'netease');
    assert.deepEqual(out.songs.map(s => s.id), ['1', '2', '7']);
});

test('known rows are updated in place instead of duplicated', () => {
    const base = [song(1), song(2)];
    const seen = base.map(toFingerprint);
    const raw = [song(2, 'renamed')];
    const out = reconcileAfterAnchor(base, seen, raw, 'netease');
    assert.deepEqual(out.songs.map(s => s.id), ['1', '2']);
    assert.equal(out.songs[1].name, 'renamed');
    assert.equal(out.added, 0);
});

test('missing anchor appends the page instead of dropping it', () => {
    const base = [song(1)];
    const seen = [{ id: '999', name: 'gone', artists: [] }];
    const out = reconcileAfterAnchor(base, seen, [song(5)], 'netease');
    assert.deepEqual(out.songs.map(s => s.id), ['1', '5']);
    assert.equal(out.added, 1);
});

test('unconfirmed tail is trimmed only when something was confirmed', () => {
    const songs = [song(1), song(2), song(3)];
    assert.equal(trimUnconfirmedTail(songs, [toFingerprint(song(1))], 1).length, 1);
    assert.equal(trimUnconfirmedTail(songs, [], 0).length, 3);
});

test('rows the server still places before the anchor stay put', () => {
    const base = [song(1), song(2), song(3)];
    const seen = base.map(toFingerprint);      // 锚点 3
    const raw = [song(1), song(2), song(9)];   // 1、2 仍在锚点之前，9 是新歌
    const out = reconcileAfterAnchor(base, seen, raw, 'netease');
    assert.deepEqual(out.songs.map(s => s.id), ['1', '2', '3', '9']);
    assert.equal(out.added, 1);
    assert.equal(out.removed, 0);
});

test('revalidate cursor stays constant sized no matter how much is loaded', () => {
    const many = Array.from({ length: 20000 }, (_, i) => song(i));
    const small = buildRevalidateCursor(many.slice(0, 30), 'netease');
    const huge = buildRevalidateCursor(many, 'netease');

    assert.equal(small.probes.length, huge.probes.length);
    assert.deepEqual(Object.keys(huge).sort(), ['anchorId', 'probes', 'size']);
    const bytes = JSON.stringify(huge).length;
    assert.ok(bytes < 400, `cursor should stay tiny, got ${bytes} bytes`);
    assert.equal(huge.size, 20000);
    assert.equal(huge.anchorId, '19999');
});

test('empty playlist yields an empty cursor instead of throwing', () => {
    assert.deepEqual(buildRevalidateCursor([], 'netease'), { anchorId: null, size: 0, probes: [] });
});

test('head merge prepends genuinely new favourites', () => {
    const existing = [song(1), song(2), song(3)];
    const raw = [song(90), song(91), song(1), song(2), song(3)];
    const out = reconcileHead(existing, raw, 'netease');
    assert.deepEqual(out.songs.map(s => s.id), ['90', '91', '1', '2', '3']);
    assert.equal(out.added, 2);
});

test('head merge refuses a completely foreign page', () => {
    const existing = [song(1), song(2)];
    const out = reconcileHead(existing, [song(90), song(91)], 'netease');
    assert.deepEqual(out.songs.map(s => s.id), ['1', '2']);
    assert.equal(out.added, 0);
});
