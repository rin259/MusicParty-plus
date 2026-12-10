import test from 'node:test';
import assert from 'node:assert/strict';
import {
    isMobileUserAgent,
    isBedsideViewport,
    isBedsideActive,
    isPortraitWallpaperActive,
    shouldShowFullscreenButton,
    computeBedsideRingLayout,
    computeBedsideLyricArcShift,
    groupBilingualLyrics,
    findActiveGroupIndex,
    computeCenteredLyricTargets,
    computeBedsideLyricVisuals,
    computeMarqueeState
} from './bedsideMode.js';

test('isMobileUserAgent distinguishes mobile UAs from desktop UAs', () => {
    assert.equal(isMobileUserAgent({
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36'
    }), true);
    assert.equal(isMobileUserAgent({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
    }), true);
    assert.equal(isMobileUserAgent({
        userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 EdgA/125.0.0.0 Mobile Safari/537.36'
    }), true);
    assert.equal(isMobileUserAgent({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        userAgentData: { mobile: true }
    }), true);
    assert.equal(isMobileUserAgent({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        userAgentData: { mobile: false }
    }), false);
    assert.equal(isMobileUserAgent({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15',
        maxTouchPoints: 5
    }), true);
    assert.equal(isMobileUserAgent({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15',
        maxTouchPoints: 0
    }), false);
    assert.equal(isMobileUserAgent(null), false);
});

test('isBedsideActive requires wallpaper mode and width / height >= 0.8 regardless of UA', () => {
    assert.equal(isBedsideViewport(956, 440), true);
    assert.equal(isBedsideViewport(680, 800), true); // unfolded foldable portrait (0.85)
    assert.equal(isBedsideViewport(800, 1000), true); // exact 0.8 boundary
    assert.equal(isBedsideViewport(799, 1000), false);
    assert.equal(isBedsideViewport(440, 956), false);

    assert.equal(isBedsideActive({ wallpaperActive: true, mobileUA: true, width: 956, height: 440 }), true);
    assert.equal(isBedsideActive({ wallpaperActive: true, mobileUA: true, width: 680, height: 800 }), true);
    assert.equal(isBedsideActive({ wallpaperActive: true, mobileUA: true, width: 500, height: 500 }), true);
    assert.equal(isBedsideActive({ wallpaperActive: true, mobileUA: false, width: 1920, height: 1080 }), true);
    assert.equal(isBedsideActive({ wallpaperActive: true, mobileUA: false, width: 956, height: 440 }), true);
    assert.equal(isBedsideActive({ wallpaperActive: true, width: 1280, height: 800 }), true);
    assert.equal(isBedsideActive({ wallpaperActive: true, mobileUA: false, width: 440, height: 956 }), false);
    assert.equal(isBedsideActive({ wallpaperActive: true, mobileUA: true, width: 440, height: 956 }), false);
    assert.equal(isBedsideActive({ wallpaperActive: false, mobileUA: true, width: 956, height: 440 }), false);
    assert.equal(isBedsideActive({ wallpaperActive: false, width: 1920, height: 1080 }), false);
});

test('isPortraitWallpaperActive requires wallpaper mode and width / height < 0.8 regardless of width or UA', () => {
    assert.equal(isPortraitWallpaperActive({ wallpaperActive: true, width: 440, height: 956 }), true);
    assert.equal(isPortraitWallpaperActive({ wallpaperActive: true, width: 799, height: 1000 }), true);
    assert.equal(isPortraitWallpaperActive({ wallpaperActive: true, width: 800, height: 1280 }), true);
    assert.equal(isPortraitWallpaperActive({ wallpaperActive: true, width: 1080, height: 1920 }), true);

    assert.equal(isPortraitWallpaperActive({ wallpaperActive: true, width: 800, height: 1000 }), false);
    assert.equal(isPortraitWallpaperActive({ wallpaperActive: true, width: 680, height: 800 }), false);
    assert.equal(isPortraitWallpaperActive({ wallpaperActive: true, width: 1920, height: 1080 }), false);
    assert.equal(isPortraitWallpaperActive({ wallpaperActive: true, width: 956, height: 440 }), false);

    assert.equal(isPortraitWallpaperActive({ wallpaperActive: false, width: 440, height: 956 }), false);
    assert.equal(isPortraitWallpaperActive({ wallpaperActive: false, width: 800, height: 1280 }), false);

    for (const [width, height] of [[440, 956], [799, 1000], [800, 1280], [800, 1000], [680, 800], [1920, 1080]]) {
        const bedside = isBedsideActive({ wallpaperActive: true, width, height });
        const portrait = isPortraitWallpaperActive({ wallpaperActive: true, width, height });
        assert.notEqual(bedside, portrait, `wallpaper modes must be mutually exclusive at ${width}x${height}`);
    }
});

test('shouldShowFullscreenButton only returns true on mobile devices when needed', () => {
    assert.equal(shouldShowFullscreenButton({
        isBedside: true, isMobileDevice: true, fullscreenSupported: true, isFullscreen: false, isStandalone: false
    }), true);
    assert.equal(shouldShowFullscreenButton({
        isBedside: true, isMobileDevice: false, fullscreenSupported: true, isFullscreen: false, isStandalone: false
    }), false);
    assert.equal(shouldShowFullscreenButton({
        isBedside: false, isMobileDevice: true, fullscreenSupported: true, isFullscreen: false, isStandalone: false
    }), false);
    assert.equal(shouldShowFullscreenButton({
        isBedside: true, isMobileDevice: true, fullscreenSupported: false, isFullscreen: false, isStandalone: false
    }), false);
    assert.equal(shouldShowFullscreenButton({
        isBedside: true, isMobileDevice: true, fullscreenSupported: true, isFullscreen: true, isStandalone: false
    }), false);
    assert.equal(shouldShowFullscreenButton({
        isBedside: true, isMobileDevice: true, fullscreenSupported: true, isFullscreen: false, isStandalone: true
    }), false);
});

test('computeBedsideRingLayout produces progressive SVG intervals centered left of cover', () => {
    const layout = computeBedsideRingLayout({
        viewportWidth: 956,
        viewportHeight: 440,
        coverRight: 358,
        coverSize: 285,
        lyricLeft: 518
    });

    assert.equal(layout.radiiCss.length, 4);
    const [rOuter, rWoofer, rMid, rInner] = layout.radiiCss;
    assert.ok(rOuter > rWoofer && rWoofer > rMid && rMid > rInner);

    const gap1 = rMid - rInner;
    const gap2 = rWoofer - rMid;
    const gap3 = rOuter - rWoofer;
    assert.ok(gap1 < gap2 && gap2 < gap3, `expected progressive gaps, got ${gap1}, ${gap2}, ${gap3}`);

    assert.ok(layout.centerX < 0, 'center should sit left of viewport');
    assert.equal(layout.centerY, 220);
    assert.ok(layout.canvasSize > rOuter * 2, 'canvas must enclose outermost ring');
    assert.ok(layout.centerX + rOuter < 518, 'outermost crest must clear lyric column');
});

test('computeBedsideLyricArcShift curves symmetrically leftward away from center', () => {
    assert.equal(computeBedsideLyricArcShift(0, 540, 48), 0);
    const up1 = computeBedsideLyricArcShift(-60, 540, 48);
    const down1 = computeBedsideLyricArcShift(60, 540, 48);
    const up2 = computeBedsideLyricArcShift(-160, 540, 48);
    const far = computeBedsideLyricArcShift(-500, 540, 48);

    assert.equal(up1, down1);
    assert.ok(up1 < 0);
    assert.ok(up2 < up1);
    assert.ok(far >= -48 && far < up2);
});

test('groupBilingualLyrics merges same-timestamp pairs and maps active indices', () => {
    const lines = [
        { id: 0, time: 1000, text: 'Every time I made a promise' },
        { id: 1, time: 1000, text: '每当我作出承诺' },
        { id: 2, time: 4000, text: 'Solo line' },
        { id: 3, time: 7000, text: 'Almost like a kink' },
        { id: 4, time: 7000, text: '几乎如同些怪癖' }
    ];
    const groups = groupBilingualLyrics(lines);
    assert.equal(groups.length, 3);
    assert.deepEqual(groups[0], {
        id: 0, time: 1000, primary: 'Every time I made a promise', secondary: '每当我作出承诺', startIndex: 0, endIndex: 1
    });
    assert.deepEqual(groups[1], {
        id: 2, time: 4000, primary: 'Solo line', secondary: '', startIndex: 2, endIndex: 2
    });
    assert.equal(findActiveGroupIndex(groups, -1), -1);
    assert.equal(findActiveGroupIndex(groups, 0), 0);
    assert.equal(findActiveGroupIndex(groups, 1), 0);
    assert.equal(findActiveGroupIndex(groups, 2), 1);
    assert.equal(findActiveGroupIndex(groups, 4), 2);
});

test('groupBilingualLyrics keeps same-timestamp originals separate when isTranslation flag is present', () => {
    const lines = [
        { id: '0', time: 1000, text: '人声录音：甲', isTranslation: false },
        { id: '1', time: 1000, text: '人声录音：乙', isTranslation: false },
        { id: '2', time: 2000, text: 'Hello world', isTranslation: false },
        { id: '2-tr', time: 2000, text: '你好世界', isTranslation: true },
        { id: '3', time: 3000, text: 'Doo-doo-doo', isTranslation: false }
    ];
    const groups = groupBilingualLyrics(lines);
    assert.equal(groups.length, 4);
    assert.deepEqual(groups[0], {
        id: '0', time: 1000, primary: '人声录音：甲', secondary: '', startIndex: 0, endIndex: 0
    });
    assert.deepEqual(groups[1], {
        id: '1', time: 1000, primary: '人声录音：乙', secondary: '', startIndex: 1, endIndex: 1
    });
    assert.deepEqual(groups[2], {
        id: '2', time: 2000, primary: 'Hello world', secondary: '你好世界', startIndex: 2, endIndex: 3
    });
    assert.deepEqual(groups[3], {
        id: '3', time: 3000, primary: 'Doo-doo-doo', secondary: '', startIndex: 4, endIndex: 4
    });
});

test('groupBilingualLyrics preserves word-synced words, duration, and isIntro on primary group', () => {
    const words = [{ time: 2000, duration: 400, text: 'Hello ' }, { time: 2400, duration: 600, text: 'world' }];
    const groups = groupBilingualLyrics([
        { id: 'intro-dots', time: 0, text: '· · ·', isTranslation: false, isIntro: true },
        { id: '0', time: 2000, duration: 1000, text: 'Hello world', words, isTranslation: false },
        { id: '0-tr', time: 2000, text: '你好世界', isTranslation: true }
    ]);
    assert.equal(groups.length, 2);
    assert.equal(groups[0].isIntro, true);
    assert.equal(groups[0].primary, '· · ·');
    assert.equal(groups[1].isIntro, undefined);
    assert.deepEqual(groups[1].words, words);
    assert.equal(groups[1].duration, 1000);
    assert.equal(groups[1].secondary, '你好世界');
});

test('computeBedsideLyricVisuals sharpens active line and monotonically blurs distant lines', () => {
    const v0 = computeBedsideLyricVisuals(0);
    const v1 = computeBedsideLyricVisuals(1);
    const v2 = computeBedsideLyricVisuals(2);
    const v4 = computeBedsideLyricVisuals(-4);

    assert.deepEqual(v0, { blur: 0, opacity: 1, scale: 1 });
    assert.ok(v0.blur < v1.blur && v1.blur < v2.blur && v2.blur < v4.blur);
    assert.ok(v0.opacity > v1.opacity && v1.opacity > v2.opacity && v2.opacity > v4.opacity);
    assert.ok(v0.scale > v1.scale && v1.scale > v2.scale && v2.scale > v4.scale);
});

test('computeBedsideLyricVisuals disables blur while preserving opacity and scale when blur is false', () => {
    for (const d of [0, 1, -1, 2, -2, 4]) {
        const withBlur = computeBedsideLyricVisuals(d);
        const noBlur = computeBedsideLyricVisuals(d, { blur: false });
        assert.equal(noBlur.blur, 0);
        assert.equal(noBlur.opacity, withBlur.opacity);
        assert.equal(noBlur.scale, withBlur.scale);
    }
});

test('computeCenteredLyricTargets centers active row at 0 and stacks neighbors symmetrically', () => {
    assert.deepEqual(computeCenteredLyricTargets([], [], 10), []);
    assert.deepEqual(computeCenteredLyricTargets([{ distance: 0 }], [18], 10), [0]);
    // Start of track: active + next
    assert.deepEqual(
        computeCenteredLyricTargets([{ distance: 0 }, { distance: 1 }], [18, 18], 10),
        [0, 28]
    );
    // End of track: prev + active
    assert.deepEqual(
        computeCenteredLyricTargets([{ distance: -1 }, { distance: 0 }], [18, 18], 10),
        [-28, 0]
    );
    // Trio with varying heights (e.g. wrapped active line)
    assert.deepEqual(
        computeCenteredLyricTargets([{ distance: -1 }, { distance: 0 }, { distance: 1 }], [18, 36, 18], 10),
        [-37, 0, 37]
    );
    // Intro before first lyric: center slot (y = 0) stays open and upcoming rows sit below center
    assert.deepEqual(
        computeCenteredLyricTargets([{ distance: 1 }, { distance: 2 }], [20, 20], 10),
        [30, 60]
    );
});

test('computeMarqueeState dwells at edges and scrolls ping-pong across overflow', () => {
    assert.deepEqual(computeMarqueeState(2000, 0), { offsetPx: 0, edge: 'none' });
    assert.deepEqual(computeMarqueeState(500, 100, { speedPxPerSec: 50, dwellMs: 1000 }), { offsetPx: 0, edge: 'right' });

    // travelMs = (100 / 50) * 1000 = 2000ms
    const midOut = computeMarqueeState(2000, 100, { speedPxPerSec: 50, dwellMs: 1000 });
    assert.equal(midOut.edge, 'both');
    assert.ok(Math.abs(midOut.offsetPx - 50) < 0.01);

    const endDwell = computeMarqueeState(3500, 100, { speedPxPerSec: 50, dwellMs: 1000 });
    assert.deepEqual(endDwell, { offsetPx: 100, edge: 'left' });

    const midBack = computeMarqueeState(5000, 100, { speedPxPerSec: 50, dwellMs: 1000 });
    assert.equal(midBack.edge, 'both');
    assert.ok(Math.abs(midBack.offsetPx - 50) < 0.01);

    const wrapped = computeMarqueeState(6100, 100, { speedPxPerSec: 50, dwellMs: 1000 });
    assert.deepEqual(wrapped, { offsetPx: 0, edge: 'right' });
});
