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
    resolveLyricTransition,
    computeVisibleStackExtent,
    computeStageViewportMetrics,
    classifyStackTransitionBounds,
    resolveNewStackRowEdge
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

test('computeVisibleStackExtent spans the whole visible slice, including a bottom row still rising in', () => {
    assert.equal(computeVisibleStackExtent([]), 0);
    // 1-line stack
    assert.equal(computeVisibleStackExtent([{ height: 15, p: 0 }]), 15);
    // 2-line NetEase pure-music stack (e.g. composer + "纯音乐，请欣赏")
    const twoTargets = computeBottomStackTargets([15, 15], 4); // [-19, 0]
    assert.equal(
        computeVisibleStackExtent([
            { height: 15, p: twoTargets[0] },
            { height: 15, p: twoTargets[1] }
        ]),
        34
    );
    // Wrapped multi-line rows
    const wrappedTargets = computeBottomStackTargets([30, 15, 30], 4); // [-53, -34, 0]
    assert.equal(
        computeVisibleStackExtent([
            { height: 30, p: wrappedTargets[0] },
            { height: 15, p: wrappedTargets[1] },
            { height: 30, p: wrappedTargets[2] }
        ]),
        83
    );
    // Mid-spring: the entering bottom row sits at p = +18, i.e. BELOW the bottom edge.
    // Measured from the newest row's bottom (not the oldest row's top) so the stage grows
    // and the line does not hang past the floor while it rises in.
    assert.equal(
        computeVisibleStackExtent([
            { height: 15, p: 0 },
            { height: 45, p: 18 }
        ]),
        33
    );
});

test('computeStageViewportMetrics hugs short content without fade and clamps cleanly with smooth top fade', () => {
    assert.deepEqual(computeStageViewportMetrics(0, 224), {
        height: 0, overflow: 0, fadePx: 0, isCapped: false
    });
    // Short 2-line pure music: no blank gap, no top fade clipping
    assert.deepEqual(computeStageViewportMetrics(34, 224), {
        height: 34, overflow: 0, fadePx: 0, isCapped: false
    });
    // Exactly at ceiling: capped, still zero overflow fade
    assert.deepEqual(computeStageViewportMetrics(224, 224), {
        height: 224, overflow: 0, fadePx: 0, isCapped: true
    });
    // Just past ceiling: height stops at 224 and fade ramps smoothly with overflow
    assert.deepEqual(computeStageViewportMetrics(243, 224), {
        height: 224, overflow: 19, fadePx: 19, isCapped: true
    });
    // Well past ceiling: fade caps at 22% of maxHeight
    const deep = computeStageViewportMetrics(300, 224);
    assert.equal(deep.height, 224);
    assert.equal(deep.overflow, 76);
    assert.ok(Math.abs(deep.fadePx - 224 * 0.22) < 1e-9);
    assert.equal(deep.isCapped, true);
    // Uncapped mode
    assert.deepEqual(computeStageViewportMetrics(120, null), {
        height: 120, overflow: 0, fadePx: 0, isCapped: false
    });
    assert.deepEqual(computeStageViewportMetrics(120, 0), {
        height: 120, overflow: 0, fadePx: 0, isCapped: false
    });
});

test('classifyStackTransitionBounds and resolveNewStackRowEdge classify multi-line forward entries as bottom and backward seeks as top', () => {
    const mk = (...ids) => ids.map(id => ({ id }));

    // 1-line forward advance
    const b1 = classifyStackTransitionBounds(mk(0, 1, 2), mk(0, 1));
    assert.deepEqual(b1, { firstPrevPos: 0, lastPrevPos: 1 });
    assert.equal(resolveNewStackRowEdge(2, b1), 'bottom');

    // 2-line bilingual forward advance: BOTH new rows enter from bottom
    const b2 = classifyStackTransitionBounds(mk(0, 1, 2, 3), mk(0, 1));
    assert.deepEqual(b2, { firstPrevPos: 0, lastPrevPos: 1 });
    assert.equal(resolveNewStackRowEdge(2, b2), 'bottom');
    assert.equal(resolveNewStackRowEdge(3, b2), 'bottom');

    // 3-line forward advance with top eviction: all new bottom rows enter from bottom
    const b3 = classifyStackTransitionBounds(mk(2, 3, 4, 5), mk(0, 1, 2));
    assert.deepEqual(b3, { firstPrevPos: 0, lastPrevPos: 0 });
    assert.equal(resolveNewStackRowEdge(1, b3), 'bottom');
    assert.equal(resolveNewStackRowEdge(2, b3), 'bottom');
    assert.equal(resolveNewStackRowEdge(3, b3), 'bottom');

    // Backward seek revealing older history at the top
    const bBack = classifyStackTransitionBounds(mk(0, 1, 2, 3), mk(2, 3, 4));
    assert.deepEqual(bBack, { firstPrevPos: 2, lastPrevPos: 3 });
    assert.equal(resolveNewStackRowEdge(0, bBack), 'top');
    assert.equal(resolveNewStackRowEdge(1, bBack), 'top');

    // Empty / no overlap falls back to bottom
    const bEmpty = classifyStackTransitionBounds(mk(4, 5), []);
    assert.deepEqual(bEmpty, { firstPrevPos: -1, lastPrevPos: -1 });
    assert.equal(resolveNewStackRowEdge(0, bEmpty), 'bottom');
    assert.equal(resolveNewStackRowEdge(1, bEmpty), 'bottom');
});
