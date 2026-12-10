// Pure logic for Landscape / Wide Immersive (Bedside) Mode.

const MOBILE_UA_RE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|HarmonyOS/i;

export const BEDSIDE_MIN_ASPECT_RATIO = 0.8;

// Progressive cumulative fractions matching the 4 acoustic arcs in the Bedside SVG
// (_Image5.._Image2 widths: 1016, 1111, 1281, 1549 -> gaps 95 : 170 : 268).
export const BEDSIDE_RING_FRACTIONS = [1.0, 0.497, 0.178, 0.0];

/**
 * Returns true when the browser presents a mobile/tablet user agent
 * (including iPadOS Safari desktop-class UA with multi-touch).
 */
export function isMobileUserAgent(nav = typeof navigator !== 'undefined' ? navigator : null) {
    if (!nav) return false;
    if (nav.userAgentData && typeof nav.userAgentData.mobile === 'boolean') {
        if (nav.userAgentData.mobile) return true;
    }
    const ua = typeof nav.userAgent === 'string' ? nav.userAgent : '';
    if (MOBILE_UA_RE.test(ua)) return true;
    return /Macintosh/i.test(ua) && Number(nav.maxTouchPoints) > 1;
}

/**
 * Unified Bedside viewport check: aspect ratio width / height >= 0.8
 * (covers landscape phones, landscape tablets, and unfolded foldables in any orientation).
 */
export function isBedsideViewport(width, height) {
    return Boolean(width > 0 && height > 0 && (width / height) >= BEDSIDE_MIN_ASPECT_RATIO);
}

/**
 * Immersive Bedside Mode applies whenever wallpaper mode is active and
 * the viewport aspect ratio meets `width / height >= 0.8` (any device UA).
 */
export function isBedsideActive({ wallpaperActive, width, height }) {
    return Boolean(wallpaperActive && isBedsideViewport(width, height));
}

/**
 * Portrait immersive mode applies whenever wallpaper mode is active and
 * the viewport aspect ratio is below `0.8` (any viewport width or device UA).
 */
export function isPortraitWallpaperActive({ wallpaperActive, width, height }) {
    return Boolean(wallpaperActive && !isBedsideViewport(width, height));
}

/**
 * The bottom-right circular fullscreen button appears only when needed:
 * on mobile devices in Bedside Mode when Fullscreen API is supported,
 * not currently fullscreen, and not running as a standalone/fullscreen PWA.
 * Desktop users can use F11 directly.
 */
export function shouldShowFullscreenButton({ isBedside, isMobileDevice = false, fullscreenSupported, isFullscreen, isStandalone }) {
    return Boolean(isBedside && isMobileDevice && fullscreenSupported && !isFullscreen && !isStandalone);
}

/**
 * Computes the 4-ring acoustic arc geometry matching the Bedside SVG layout.
 * Radii are ordered outermost -> innermost to align with AudioVisualizer.rings
 * ([radiator, woofer, mid, tweeter]).
 */
export function computeBedsideRingLayout({ viewportWidth, viewportHeight, coverRight, coverSize, lyricLeft }) {
    const W = Math.max(1, Number(viewportWidth) || 0);
    const H = Math.max(1, Number(viewportHeight) || 0);
    const size = Math.max(0, Number(coverSize) || 0);
    const cRight = Number.isFinite(coverRight) ? coverRight : W * 0.37;
    const lLeft = Number.isFinite(lyricLeft) ? lyricLeft : W * 0.54;

    const innerRight = cRight - size * 0.065;
    const outerRight = Math.max(
        innerRight + 48,
        Math.min(lLeft - Math.max(8, W * 0.01), W * 0.56)
    );
    const span = Math.max(48, outerRight - innerRight);
    const outerRadius = Math.max(H * 1.22, outerRight + W * 0.035);
    const centerX = outerRight - outerRadius;
    const centerY = H * 0.5;
    const innerRadius = outerRadius - span;

    const radiiCss = BEDSIDE_RING_FRACTIONS.map(fraction => innerRadius + span * fraction);
    const canvasSize = Math.ceil((outerRadius + 40) * 2);

    return {
        centerX,
        centerY,
        canvasSize,
        outerRadius,
        innerRadius,
        radiiCss
    };
}

/**
 * Computes leftward (negative) horizontal offset for a lyric line at vertical offset `dy`
 * from the stage center so lines above and below follow the curvature of the left acoustic ring.
 */
export function computeBedsideLyricArcShift(dy, arcRadius, maxShift = 56) {
    if (!(arcRadius > 0) || !Number.isFinite(dy)) return 0;
    const clamped = Math.min(Math.abs(dy), arcRadius * 0.85);
    const chord = arcRadius - Math.sqrt(Math.max(0, arcRadius * arcRadius - clamped * clamped));
    const shift = Math.min(Math.max(0, maxShift), chord * 1.15);
    return shift === 0 ? 0 : -shift;
}

/**
 * Groups consecutive parsed lyric entries sharing the exact same timestamp into
 * bilingual display couplets. Single-language lines keep `secondary: ''`.
 */
export function groupBilingualLyrics(lines) {
    if (!Array.isArray(lines) || lines.length === 0) return [];
    const groups = [];
    let i = 0;
    while (i < lines.length) {
        const first = lines[i];
        const hasExplicitFlag = typeof first.isTranslation === 'boolean';
        let j = i + 1;
        while (
            j < lines.length
            && lines[j].time === first.time
            && (!hasExplicitFlag || lines[j].isTranslation === true)
        ) {
            j++;
        }
        const secondary = j > i + 1
            ? lines.slice(i + 1, j).map(item => item.text).filter(Boolean).join('\n')
            : '';
        const group = {
            id: first.id ?? i,
            time: first.time,
            primary: first.text,
            secondary,
            startIndex: i,
            endIndex: j - 1
        };
        if (Array.isArray(first.words) && first.words.length > 0) {
            group.words = first.words;
            group.duration = first.duration;
        }
        if (first.isIntro) {
            group.isIntro = true;
        }
        groups.push(group);
        i = j;
    }
    return groups;
}

/**
 * Maps a raw active line index (from findActiveLyricIndex) to its grouped index.
 */
export function findActiveGroupIndex(groups, activeLineIndex) {
    if (!Array.isArray(groups) || groups.length === 0 || activeLineIndex < 0) return -1;
    for (let i = 0; i < groups.length; i++) {
        if (activeLineIndex >= groups[i].startIndex && activeLineIndex <= groups[i].endIndex) {
            return i;
        }
    }
    return groups.length - 1;
}

/**
 * Computes centered vertical offsets (dy from stage center) for a visible lyric slice.
 * The active line (`distance === 0`) anchors at `0`; lines above stack upward (negative dy)
 * and lines below stack downward (positive dy), separated by `rowGapPx`.
 */
export function computeCenteredLyricTargets(slice, heights, rowGapPx = 18) {
    const n = Array.isArray(slice) ? slice.length : 0;
    if (n === 0) return [];
    const gap = Math.max(0, Number(rowGapPx) || 0);
    const targets = new Array(n).fill(0);
    const centerPos = slice.findIndex(item => item.distance === 0);
    const h = (i) => Math.max(0, Number(heights?.[i]) || 0);

    if (centerPos < 0 && (Number(slice[0]?.distance) || 0) > 0) {
        let downCursor = h(0) * 0.5;
        for (let i = 0; i < n; i++) {
            downCursor += gap + h(i) * 0.5;
            targets[i] = downCursor;
            downCursor += h(i) * 0.5;
        }
        return targets;
    }

    const pivot = centerPos >= 0 ? centerPos : 0;

    targets[pivot] = 0;

    let upCursor = -(h(pivot) * 0.5);
    for (let i = pivot - 1; i >= 0; i--) {
        upCursor -= gap + h(i) * 0.5;
        targets[i] = upCursor;
        upCursor -= h(i) * 0.5;
    }

    let downCursor = h(pivot) * 0.5;
    for (let i = pivot + 1; i < n; i++) {
        downCursor += gap + h(i) * 0.5;
        targets[i] = downCursor;
        downCursor += h(i) * 0.5;
    }

    return targets;
}

/**
 * Spicy Lyrics Bloom visual target state (blur, opacity, scale) by line distance from active focus.
 * Pass `{ blur: false }` (used by portrait 3-line mode) to keep identical opacity/scale without blur.
 */
export function computeBedsideLyricVisuals(distanceFromActive, { blur = true } = {}) {
    const d = Math.abs(Number(distanceFromActive) || 0);
    if (d === 0) {
        return { blur: 0, opacity: 1, scale: 1 };
    }
    if (d === 1) {
        return { blur: blur ? 1.4 : 0, opacity: 0.46, scale: 0.96 };
    }
    if (d === 2) {
        return { blur: blur ? 2.8 : 0, opacity: 0.28, scale: 0.93 };
    }
    return {
        blur: blur ? Math.min(6.2, 1.35 * d) : 0,
        opacity: Math.max(0.11, 0.34 / Math.pow(d, 0.72)),
        scale: Math.max(0.89, 1 - d * 0.03)
    };
}

/**
 * Ping-pong marquee timing for overflowing titles/artists:
 * dwells at start (right edge faded), pans smoothly to end (both edges faded),
 * dwells at end (left edge faded), then pans smoothly back to start.
 */
export function computeMarqueeState(elapsedMs, overflowPx, { speedPxPerSec = 34, dwellMs = 1500 } = {}) {
    if (!(overflowPx > 1)) {
        return { offsetPx: 0, edge: 'none' };
    }
    const safeSpeed = Math.max(10, Number(speedPxPerSec) || 34);
    const safeDwell = Math.max(200, Number(dwellMs) || 1500);
    const travelMs = Math.max(800, (overflowPx / safeSpeed) * 1000);
    const cycleMs = safeDwell * 2 + travelMs * 2;
    const t = ((Number(elapsedMs) || 0) % cycleMs + cycleMs) % cycleMs;

    if (t < safeDwell) {
        return { offsetPx: 0, edge: 'right' };
    }
    if (t < safeDwell + travelMs) {
        const u = (t - safeDwell) / travelMs;
        const eased = 0.5 - 0.5 * Math.cos(Math.PI * u);
        return { offsetPx: overflowPx * eased, edge: 'both' };
    }
    if (t < safeDwell * 2 + travelMs) {
        return { offsetPx: overflowPx, edge: 'left' };
    }
    const u = (t - (safeDwell * 2 + travelMs)) / travelMs;
    const eased = 0.5 - 0.5 * Math.cos(Math.PI * u);
    return { offsetPx: overflowPx * (1 - eased), edge: 'both' };
}
