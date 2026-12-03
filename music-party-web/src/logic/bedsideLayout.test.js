import test from 'node:test';
import assert from 'node:assert/strict';
import { isBedsideWallpaperViewport, bedsideRingCoverBasis } from './bedsideLayout.js';

test('isBedsideWallpaperViewport activates for mobile portrait, landscape phones, and coarse compact viewports', () => {
    assert.equal(isBedsideWallpaperViewport({ wallpaperActive: false, width: 390, height: 844 }), false);
    assert.equal(isBedsideWallpaperViewport({ wallpaperActive: true, width: 390, height: 844 }), true);
    assert.equal(isBedsideWallpaperViewport({ wallpaperActive: true, width: 844, height: 390 }), true);
    assert.equal(isBedsideWallpaperViewport({ wallpaperActive: true, width: 932, height: 430, coarsePointer: true }), true);
    assert.equal(isBedsideWallpaperViewport({ wallpaperActive: true, width: 1280, height: 800, coarsePointer: false }), false);
    assert.equal(isBedsideWallpaperViewport({ wallpaperActive: true, width: 1440, height: 900, coarsePointer: false }), false);
});

test('bedsideRingCoverBasis scales within bounded range for centered ring geometry', () => {
    assert.equal(bedsideRingCoverBasis(844, 390), 109);
    assert.equal(bedsideRingCoverBasis(390, 844), 109);
    assert.equal(bedsideRingCoverBasis(200, 200), 88);
    assert.equal(bedsideRingCoverBasis(1200, 1000), 220);
    assert.equal(bedsideRingCoverBasis(0, 0), 120);
});
