import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_SHOW_TRANSLATION,
    LYRIC_SETTINGS_KEY,
    normalizeLyricSettings
} from './lyricSettings.js';

test('normalizeLyricSettings defaults showTranslation to true and accepts explicit booleans only', () => {
    assert.equal(LYRIC_SETTINGS_KEY, 'mp_lyric_settings');
    assert.equal(DEFAULT_SHOW_TRANSLATION, true);
    assert.deepEqual(normalizeLyricSettings(), { showTranslation: true });
    assert.deepEqual(normalizeLyricSettings(null), { showTranslation: true });
    assert.deepEqual(normalizeLyricSettings({}), { showTranslation: true });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: 'false' }), { showTranslation: true });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: 0 }), { showTranslation: true });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: false }), { showTranslation: false });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: true }), { showTranslation: true });
});
