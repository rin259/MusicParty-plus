/**
 * Determines whether the current viewport should render the Mobile Bedside Immersive layout:
 * left album cover + playback/volume controls, centered acoustic ring visualizer,
 * and right synced lyrics + audio telemetry.
 */
export function isBedsideWallpaperViewport({
    wallpaperActive = false,
    width = 1280,
    height = 800,
    coarsePointer = false
} = {}) {
    if (!wallpaperActive) return false;
    if (width < 768) return true;
    if (height <= 560 && width > height) return true;
    if (coarsePointer && Math.min(width, height) <= 560) return true;
    return false;
}

/**
 * Computes a balanced virtual cover basis for AudioVisualizer.layoutRings()
 * when the album cover sits on the left column rather than covering the center canvas.
 */
export function bedsideRingCoverBasis(hostWidth, hostHeight) {
    const shortSide = Math.min(hostWidth || 0, hostHeight || 0);
    if (shortSide <= 0) return 120;
    return Math.max(88, Math.min(220, Math.round(shortSide * 0.28)));
}
