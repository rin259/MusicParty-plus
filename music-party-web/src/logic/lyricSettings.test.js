import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_SHOW_TRANSLATION,
    DEFAULT_WORD_SYNCED,
    LYRIC_SETTINGS_KEY,
    normalizeLyricSettings
} from './lyricSettings.js';

test('normalizeLyricSettings defaults showTranslation and wordSynced to true and accepts explicit booleans only', () => {
    assert.equal(LYRIC_SETTINGS_KEY, 'mp_lyric_settings');
    assert.equal(DEFAULT_SHOW_TRANSLATION, true);
    assert.equal(DEFAULT_WORD_SYNCED, true);
    assert.deepEqual(normalizeLyricSettings(), { showTranslation: true, wordSynced: true });
    assert.deepEqual(normalizeLyricSettings(null), { showTranslation: true, wordSynced: true });
    assert.deepEqual(normalizeLyricSettings({}), { showTranslation: true, wordSynced: true });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: 'false', wordSynced: 'false' }), { showTranslation: true, wordSynced: true });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: 0, wordSynced: 0 }), { showTranslation: true, wordSynced: true });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: false }), { showTranslation: false, wordSynced: true });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: true, wordSynced: false }), { showTranslation: true, wordSynced: false });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: false, wordSynced: false }), { showTranslation: false, wordSynced: false });
});
