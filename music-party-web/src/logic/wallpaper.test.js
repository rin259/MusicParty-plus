import test from 'node:test';
import assert from 'node:assert/strict';
import { isInWallpaperBand, normalizeWallpaperRoom, normalizeWallpaperSettings, pickWallpaperEdge } from './wallpaper.js';

test('dead zone offsets the reaction band and does not add to its width', () => {
    const nearTop = distance => isInWallpaperBand(distance, 800, 48, 15);
    assert.equal(nearTop(0), false);
    assert.equal(nearTop(47), false);
    assert.equal(nearTop(48), true);
    assert.equal(nearTop(62), true);
    assert.equal(nearTop(63), false);
});

test('opposite reaction bands stay separate on a small viewport', () => {
    assert.equal(isInWallpaperBand(89, 180, 240, 240), true);
    assert.equal(isInWallpaperBand(90, 180, 240, 240), false);
});

test('dead zones and reaction distances link independently and survive saved settings', () => {
    const settings = normalizeWallpaperSettings({
        deadZone: { linked: false, edges: { top: 48, right: -5, bottom: 250 } },
        reaction: { linked: true, edges: { top: 15, right: 90 } }
    });
    assert.deepEqual(settings.deadZone.edges, { top: 48, right: 0, bottom: 240, left: 0 });
    assert.deepEqual(settings.reaction.edges, { top: 15, right: 15, bottom: 15, left: 15 });
    assert.deepEqual(normalizeWallpaperSettings(JSON.parse(JSON.stringify(settings))), settings);
    assert.equal(normalizeWallpaperSettings().reaction.edges.bottom, 24);
});

test('wallpaper launch remembers the selected code separately from whether the room was entered', () => {
    assert.deepEqual(normalizeWallpaperRoom({ roomId: ' MAIN ', entered: true }), { roomId: 'main', entered: true });
    assert.deepEqual(normalizeWallpaperRoom({ roomId: 'main', entered: false }), { roomId: 'main', entered: false });
    assert.deepEqual(normalizeWallpaperRoom({ roomId: ' ', entered: true }), { roomId: '', entered: false });
    assert.deepEqual(normalizeWallpaperRoom(), { roomId: '', entered: false });
});

test('pickWallpaperEdge prioritizes top over left/right at top corners and bottom over left/right at bottom corners', () => {
    const settings = normalizeWallpaperSettings();
    const size = { width: 400, height: 800 };

    // Top-right corner: both top (8px) and right (8px) are in band -> top wins.
    assert.equal(pickWallpaperEdge({ top: 8, right: 8, bottom: 792, left: 392 }, size, settings, { touchMode: true }), 'top');
    // Top-left corner: both top and left are in band -> top wins.
    assert.equal(pickWallpaperEdge({ top: 8, right: 392, bottom: 792, left: 8 }, size, settings, { touchMode: true }), 'top');
    // Bottom-right corner when bottom is enabled -> bottom wins.
    assert.equal(pickWallpaperEdge({ top: 792, right: 8, bottom: 8, left: 392 }, size, settings, { touchMode: true }), 'bottom');
    // Bottom-right corner when bottom is disabled (Bedside mode) -> right wins.
    assert.equal(
        pickWallpaperEdge({ top: 792, right: 8, bottom: 8, left: 392 }, size, settings, { touchMode: true, disabledEdges: ['bottom'] }),
        'right'
    );
    // Mid-height right and left edges.
    assert.equal(pickWallpaperEdge({ top: 400, right: 10, bottom: 400, left: 390 }, size, settings, { touchMode: true }), 'right');
    assert.equal(pickWallpaperEdge({ top: 400, right: 390, bottom: 400, left: 10 }, size, settings, { touchMode: true }), 'left');
    // Center of viewport -> null.
    assert.equal(pickWallpaperEdge({ top: 400, right: 200, bottom: 400, left: 200 }, size, settings, { touchMode: true }), null);
});

test('pickWallpaperEdge enforces minimum touch reaction width even when configured reaction is smaller', () => {
    const settings = normalizeWallpaperSettings({ reaction: { linked: true, edges: { top: 10 } } });
    const size = { width: 400, height: 800 };
    assert.equal(pickWallpaperEdge({ top: 18, right: 200, bottom: 782, left: 200 }, size, settings, { touchMode: false }), null);
    assert.equal(pickWallpaperEdge({ top: 18, right: 200, bottom: 782, left: 200 }, size, settings, { touchMode: true }), 'top');
});
