import test from 'node:test';
import assert from 'node:assert/strict';
import {
    parseLyrics,
    normalizeLyricPayload,
    parseLyricsWithTranslation,
    buildDisplayLyrics
} from './parser.js';

test('normalizeLyricPayload handles strings, objects, and empty values', () => {
    assert.deepEqual(normalizeLyricPayload('[00:01.00]Hello'), { lrc: '[00:01.00]Hello', tlyric: '' });
    assert.deepEqual(
        normalizeLyricPayload({ lrc: '[00:01.00]Hello', tlyric: '[00:01.00]你好', romalrc: 'ignored' }),
        { lrc: '[00:01.00]Hello', tlyric: '[00:01.00]你好' }
    );
    assert.deepEqual(normalizeLyricPayload(null), { lrc: '', tlyric: '' });
    assert.deepEqual(normalizeLyricPayload({}), { lrc: '', tlyric: '' });
});

test('parseLyrics supports 1-3 digit fractional seconds and colon milliseconds while ignoring negative ms', () => {
    const lrc = [
        '[00:00.00-1] 制作人 : Test',
        '[00:01.5]One digit',
        '[00:02:34]Colon ms',
        '[00:03.456]Three digits'
    ].join('\n');
    const parsed = parseLyrics(lrc);
    assert.deepEqual(parsed.map(l => ({ time: l.time, text: l.text })), [
        { time: 1500, text: 'One digit' },
        { time: 2340, text: 'Colon ms' },
        { time: 3456, text: 'Three digits' }
    ]);
});

test('parseLyricsWithTranslation prioritizes exact timestamp match over 1ms-close adjacent lines', () => {
    // Reproduces NetEase "STAY" pattern: [00:11.309](The Kid LAROI) vs [00:11.310]lyric
    const lrc = [
        '[00:11.309](The Kid LAROI)',
        '[00:11.310]I do the same thing I told you that I never would',
        '[00:13.959]I told you I\'d change'
    ].join('\n');
    const tlyric = [
        '[by:吃蛋炒饭送老婆]',
        '[00:11.309]',
        '[00:11.310]我曾说我有所不为 如今却出尔反尔',
        '[00:13.959]我曾说我会改变'
    ].join('\n');

    const aligned = parseLyricsWithTranslation(lrc, tlyric);
    assert.equal(aligned.length, 3);
    assert.equal(aligned[0].translation, '');
    assert.equal(aligned[1].translation, '我曾说我有所不为 如今却出尔反尔');
    assert.equal(aligned[2].translation, '我曾说我会改变');
});

test('parseLyricsWithTranslation handles tolerance fallback without stealing already-matched neighbors', () => {
    const lrc = [
        '[00:10.000]Line A',
        '[00:10.040]Line B',
        '[00:20.345]Line C'
    ].join('\n');
    const tlyric = [
        '[00:10.000]译文 A',
        '[00:10.005]游离译文', // closer to Line A (5ms) which already matched, so must NOT steal Line B (35ms)
        '[00:20.34]译文 C'      // 20340ms vs 20345ms (5ms precision difference) -> matches Line C
    ].join('\n');

    const aligned = parseLyricsWithTranslation(lrc, tlyric);
    assert.equal(aligned[0].translation, '译文 A');
    assert.equal(aligned[1].translation, '');
    assert.equal(aligned[2].translation, '译文 C');
});

test('parseLyricsWithTranslation skips empty tlyric lines, ghost empty timestamps, and // placeholders', () => {
    const lrc = [
        '[00:00.000] 作词 : 周杰伦',
        '[00:28.950]故事的小黄花',
        '[00:32.380]Doo-doo-doo',
        '[00:35.870]从出生那年就飘着'
    ].join('\n');
    const tlyric = [
        '[00:00.000]',
        '[00:28.950] ',
        '[00:32.380]//',
        '[00:35.870]'
    ].join('\n');

    const aligned = parseLyricsWithTranslation(lrc, tlyric);
    assert.equal(aligned.every(line => line.translation === ''), true);
});

test('buildDisplayLyrics emits translation rows only when enabled and translation is non-empty', () => {
    const entries = [
        { id: 0, time: 1000, text: 'Line 1', translation: '第一行' },
        { id: 1, time: 2000, text: 'Line 2', translation: '' }
    ];

    const withTr = buildDisplayLyrics(entries, { showTranslation: true });
    assert.deepEqual(withTr, [
        { id: '0', time: 1000, text: 'Line 1', isTranslation: false },
        { id: '0-tr', time: 1000, text: '第一行', isTranslation: true },
        { id: '1', time: 2000, text: 'Line 2', isTranslation: false }
    ]);

    const withoutTr = buildDisplayLyrics(entries, { showTranslation: false });
    assert.deepEqual(withoutTr, [
        { id: '0', time: 1000, text: 'Line 1', isTranslation: false },
        { id: '1', time: 2000, text: 'Line 2', isTranslation: false }
    ]);
});
