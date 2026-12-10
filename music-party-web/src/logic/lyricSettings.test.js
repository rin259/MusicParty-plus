import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_SHOW_TRANSLATION,
    DEFAULT_TIME_OFFSET_MS,
    DEFAULT_WORD_SYNCED,
    LYRIC_SETTINGS_KEY,
    LYRIC_TIME_OFFSET_STEP_MS,
    formatLyricTimeOffset,
    normalizeLyricSettings,
    normalizeLyricTimeOffsetMs
} from './lyricSettings.js';

test('normalizeLyricSettings defaults showTranslation, wordSynced, and timeOffsetMs cleanly', () => {
    assert.equal(LYRIC_SETTINGS_KEY, 'mp_lyric_settings');
    assert.equal(DEFAULT_SHOW_TRANSLATION, true);
    assert.equal(DEFAULT_WORD_SYNCED, true);
    assert.equal(DEFAULT_TIME_OFFSET_MS, 0);
    assert.equal(LYRIC_TIME_OFFSET_STEP_MS, 500);
    assert.deepEqual(normalizeLyricSettings(), { showTranslation: true, wordSynced: true, timeOffsetMs: 0 });
    assert.deepEqual(normalizeLyricSettings(null), { showTranslation: true, wordSynced: true, timeOffsetMs: 0 });
    assert.deepEqual(normalizeLyricSettings({}), { showTranslation: true, wordSynced: true, timeOffsetMs: 0 });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: 'false', wordSynced: 'false', timeOffsetMs: '500' }), { showTranslation: true, wordSynced: true, timeOffsetMs: 0 });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: 0, wordSynced: 0, timeOffsetMs: NaN }), { showTranslation: true, wordSynced: true, timeOffsetMs: 0 });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: false }), { showTranslation: false, wordSynced: true, timeOffsetMs: 0 });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: true, wordSynced: false, timeOffsetMs: -1500 }), { showTranslation: true, wordSynced: false, timeOffsetMs: -1500 });
    assert.deepEqual(normalizeLyricSettings({ showTranslation: false, wordSynced: false, timeOffsetMs: 12500 }), { showTranslation: false, wordSynced: false, timeOffsetMs: 12500 });
});

test('normalizeLyricTimeOffsetMs and formatLyricTimeOffset allow unbounded positive/negative values', () => {
    assert.equal(normalizeLyricTimeOffsetMs(-0), 0);
    assert.equal(normalizeLyricTimeOffsetMs(Infinity), 0);
    assert.equal(normalizeLyricTimeOffsetMs(15000), 15000);
    assert.equal(normalizeLyricTimeOffsetMs(-45000), -45000);
    assert.equal(formatLyricTimeOffset(0), '0.0s');
    assert.equal(formatLyricTimeOffset(500), '+0.5s');
    assert.equal(formatLyricTimeOffset(-1500), '-1.5s');
    assert.equal(formatLyricTimeOffset(12500), '+12.5s');
    assert.equal(formatLyricTimeOffset(1250), '+1.25s');
});
