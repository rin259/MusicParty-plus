// Bloom cascade lyric motion physics modeled after Spicy Lyrics (critically damped spring + staggered ripple).

export const BLOOM_CONFIG = {
    frequency: 2.1,       // Hz (critically damped: zero overshoot, velocity-preserving)
    stepMs: 36,           // base stagger delay between adjacent rows
    falloff: 0.9,         // successive delay falloff so upper history closes ranks
    maxDelayMs: 180,      // cap delay so distant history rows never feel sluggish
    enterLeadMs: 16,      // brief lead so the previous active line starts lifting first
    enterOffsetPx: 18,    // bottom entry offset for the newly active line
    enterBlurPx: 6,       // initial blur on the bottom newly appearing line
    settlePx: 0.2,
    settleSpeed: 4,
    maxStepSec: 0.05
};

/**
 * Binary search for the highest lyric index whose timestamp <= currentTimeMs.
 * Returns -1 before the first lyric timestamp or when lines is empty.
 */
export function findActiveLyricIndex(lines, currentTimeMs) {
    if (!Array.isArray(lines) || lines.length === 0) return -1;
    let lo = 0;
    let hi = lines.length - 1;
    let ans = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (lines[mid].time <= currentTimeMs) {
            ans = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return ans;
}

/**
 * Exact critically-damped spring integration (Fraktality/Spicy Lyrics).
 * Never overshoots into neighbouring lines and preserves velocity `v` on mid-flight retargets.
 */
export function stepCriticallyDampedSpring(row, dt, omega) {
    const q = Math.exp(-omega * dt);
    const o = row.p - row.goal;
    const k = row.v + omega * o;
    row.p = (o + k * dt) * q + row.goal;
    row.v = (row.v - omega * k * dt) * q;
    return row.p;
}

export function isSpringSettled(row, config = BLOOM_CONFIG) {
    return Math.abs(row.p - row.goal) <= config.settlePx && Math.abs(row.v) <= config.settleSpeed;
}

/**
 * Staggered cascade delay (ms) by rank from the first moving row.
 * rank = 0 starts immediately; each successive row waits slightly longer with exponential falloff.
 */
export function computeCascadeDelay(rank, config = BLOOM_CONFIG) {
    if (rank <= 0) return 0;
    let delay = 0;
    let step = config.stepMs;
    for (let i = 0; i < rank; i++) {
        delay += step;
        step *= config.falloff;
    }
    return Math.min(config.maxDelayMs, Math.round(delay));
}

/**
 * Computes bottom-anchored Y targets for a chronological slice of lines (oldest -> newest).
 * The newest (active) line sits at y = 0; older lines stack upward at negative Y offsets.
 */
export function computeBottomStackTargets(heights, gap = 4) {
    const n = heights.length;
    if (n === 0) return [];
    const targets = new Array(n).fill(0);
    let cursor = 0;
    for (let i = n - 1; i >= 0; i--) {
        targets[i] = cursor === 0 ? 0 : -cursor;
        cursor += Math.max(0, heights[i] || 0) + gap;
    }
    return targets;
}

/**
 * Decides whether a lyric index transition should animate with Bloom cascade or snap instantly.
 */
export function resolveLyricTransition(prevIdx, nextIdx, { trackChanged = false, resized = false } = {}) {
    if (trackChanged || resized) return 'instant';
    if (prevIdx < 0 || nextIdx < 0) return 'instant';
    if (Math.abs(nextIdx - prevIdx) > 3) return 'instant';
    return 'bloom';
}
