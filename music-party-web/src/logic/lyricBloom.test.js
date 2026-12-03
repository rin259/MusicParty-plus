import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLyrics } from '../utils/parser.js';
import {
    BLOOM_CONFIG,
    findActiveLyricIndex,
    stepCriticallyDampedSpring,
    isSpringSettled,
    computeCascadeDelay,
    computeBottomStackTargets,
    resolveLyricTransition
} from './lyricBloom.js';

test('parseLyrics expands multi-timestamp lines, preserves duplicate timestamps, and assigns unique ids', () => {
    const lrc = [
        '[00:05.00][00:20.50]Chorus line',
        '[00:10.00]Original line',
        '[00:10.00]Translated line',
        '[00:02.25]Intro'
    ].join('\n');
    const parsed = parseLyrics(lrc);
    assert.equal(parsed.length, 5);
    assert.deepEqual(parsed.map(l => l.text), ['Intro', 'Chorus line', 'Original line', 'Translated line', 'Chorus line']);
    assert.deepEqual(parsed.map(l => l.id), [0, 1, 2, 3, 4]);
    assert.equal(parsed[0].time, 2250);
    assert.equal(parsed[4].time, 20500);
});

test('findActiveLyricIndex locates active line via binary search', () => {
    const lines = [
        { id: 0, time: 1000, text: 'a' },
        { id: 1, time: 3000, text: 'b' },
        { id: 2, time: 3000, text: 'b-tr' },
        { id: 3, time: 6000, text: 'c' }
    ];
    assert.equal(findActiveLyricIndex([], 1000), -1);
    assert.equal(findActiveLyricIndex(lines, 500), -1);
    assert.equal(findActiveLyricIndex(lines, 1000), 0);
    assert.equal(findActiveLyricIndex(lines, 2999), 0);
    assert.equal(findActiveLyricIndex(lines, 3000), 2);
    assert.equal(findActiveLyricIndex(lines, 9999), 3);
});

test('critically damped spring converges without overshoot and preserves velocity on retarget', () => {
    const omega = 2 * Math.PI * BLOOM_CONFIG.frequency;
    const row = { p: 0, v: 0, goal: -32 };
    for (let i = 0; i < 120; i++) {
        stepCriticallyDampedSpring(row, 1 / 60, omega);
        assert.ok(row.p >= -32.001 && row.p <= 0.001, `must not overshoot goal: ${row.p}`);
    }
    assert.equal(isSpringSettled(row), true);

    // Mid-flight retarget retains velocity continuity
    const active = { p: 0, v: 0, goal: -30 };
    for (let i = 0; i < 8; i++) stepCriticallyDampedSpring(active, 1 / 60, omega);
    const vBefore = active.v;
    assert.ok(vBefore < 0, 'moving upward before retarget');
    active.goal = -60;
    stepCriticallyDampedSpring(active, 1 / 60, omega);
    assert.ok(active.v < 0 && Math.abs(active.v - vBefore) < Math.abs(vBefore) * 3);
});

test('cascade delays increase monotonically with cap and bottom stack targets accumulate upward', () => {
    const d0 = computeCascadeDelay(0);
    const d1 = computeCascadeDelay(1);
    const d2 = computeCascadeDelay(2);
    const d20 = computeCascadeDelay(20);
    assert.equal(d0, 0);
    assert.ok(d0 < d1 && d1 < d2);
    assert.equal(d20, BLOOM_CONFIG.maxDelayMs);

    assert.deepEqual(computeBottomStackTargets([20, 40, 20], 4), [-68, -24, 0]);
    assert.deepEqual(computeBottomStackTargets([]), []);
});

test('resolveLyricTransition snaps on track change, resize, init, and large jumps', () => {
    assert.equal(resolveLyricTransition(2, 3), 'bloom');
    assert.equal(resolveLyricTransition(5, 3), 'bloom');
    assert.equal(resolveLyricTransition(-1, 0), 'instant');
    assert.equal(resolveLyricTransition(2, 10), 'instant');
    assert.equal(resolveLyricTransition(2, 3, { trackChanged: true }), 'instant');
    assert.equal(resolveLyricTransition(2, 3, { resized: true }), 'instant');
});
