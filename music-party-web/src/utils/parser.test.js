import test from 'node:test';
import assert from 'node:assert/strict';
import {
    parseLyrics,
    normalizeLyricPayload,
    parseLyricsWithTranslation,
    parseYrcLyrics,
    parseTtmlLyrics,
    computeWordProgress,
    isWordLit,
    INTRO_DOTS_TEXT,
    isPureInstrumentalLyrics,
    parseStructuredLyrics,
    buildDisplayLyrics
} from './parser.js';

test('normalizeLyricPayload handles strings, objects, and empty values', () => {
    assert.deepEqual(normalizeLyricPayload('[00:01.00]Hello'), {
        lrc: '[00:01.00]Hello',
        tlyric: '',
        yrc: '',
        ytlrc: '',
        ttml: ''
    });
    assert.deepEqual(
        normalizeLyricPayload({
            lrc: '[00:01.00]Hello',
            tlyric: '[00:01.00]你好',
            yrc: '[1000,500](1000,500,0)Hello',
            ytlrc: '[00:01.00]你好',
            ttml: '<tt></tt>',
            romalrc: 'ignored'
        }),
        {
            lrc: '[00:01.00]Hello',
            tlyric: '[00:01.00]你好',
            yrc: '[1000,500](1000,500,0)Hello',
            ytlrc: '[00:01.00]你好',
            ttml: '<tt></tt>'
        }
    );
    assert.deepEqual(normalizeLyricPayload(null), { lrc: '', tlyric: '', yrc: '', ytlrc: '', ttml: '' });
    assert.deepEqual(normalizeLyricPayload({}), { lrc: '', tlyric: '', yrc: '', ytlrc: '', ttml: '' });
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
        '[00:10.005]游离译文',
        '[00:20.34]译文 C'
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

test('parseYrcLyrics ignores JSON metadata, preserves spaces/parentheses, and keeps zero-duration tokens', () => {
    const yrc = [
        '{"t":-1000,"c":[{"tx":"制作人: Test"}]}',
        '[11460,2000](11460,210,0)I (11670,300,0)need (11970,400,0)(stay)(12370,0,0),',
        '[14000,1000](14000,500,0)   '
    ].join('\n');

    const parsed = parseYrcLyrics(yrc);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].time, 11460);
    assert.equal(parsed[0].duration, 2000);
    assert.equal(parsed[0].text, 'I need (stay),');
    assert.deepEqual(parsed[0].words, [
        { time: 11460, duration: 210, text: 'I ' },
        { time: 11670, duration: 300, text: 'need ' },
        { time: 11970, duration: 400, text: '(stay)' },
        { time: 12370, duration: 0, text: ',' }
    ]);
});

test('computeWordProgress clamps cleanly and guards zero-duration punctuation tokens', () => {
    const word = { time: 1000, duration: 500, text: 'stay' };
    assert.equal(computeWordProgress(word, 999), 0);
    assert.equal(computeWordProgress(word, 1000), 0);
    assert.equal(computeWordProgress(word, 1250), 0.5);
    assert.equal(computeWordProgress(word, 1500), 1);
    assert.equal(computeWordProgress(word, 2000), 1);

    const comma = { time: 1500, duration: 0, text: ',' };
    assert.equal(computeWordProgress(comma, 1499), 0);
    assert.equal(computeWordProgress(comma, 1500), 1);
});

test('isWordLit lights word at or after its start timestamp regardless of next word or duration', () => {
    const word = { time: 1000, duration: 120, text: '快' };
    assert.equal(isWordLit(word, 999), false);
    assert.equal(isWordLit(word, 1000), true);
    assert.equal(isWordLit(word, 1500), true);

    const zeroDur = { time: 1500, duration: 0, text: ',' };
    assert.equal(isWordLit(zeroDur, 1499), false);
    assert.equal(isWordLit(zeroDur, 1500), true);
});

test('parseStructuredLyrics aligns yrc with ytlrc first and bridges missing lines via lrc -> tlyric across >1s offsets', () => {
    const payload = {
        yrc: [
            '[14000,3570](14000,1350,0)I (15350,1650,0)heard',
            '[90500,2500](90500,400,0)I (90900,800,0)remember (91700,500,0)you (92200,800,0)said'
        ].join('\n'),
        ytlrc: '[00:14.000]听说（ytlrc版）',
        lrc: [
            '[00:12.737]I heard',
            '[01:29.489]I\'ll remember you said'
        ].join('\n'),
        tlyric: [
            '[00:12.737]听说',
            '[01:29.489]我记得你说过'
        ].join('\n')
    };

    const parsed = parseStructuredLyrics(payload);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].translation, '听说（ytlrc版）');
    assert.equal(parsed[1].translation, '我记得你说过');
    assert.equal(parsed[0].words.length, 2);
});

test('parseStructuredLyrics bridges yrc -> lrc -> tlyric for Chinese/Japanese lyrics without spaces when ytlrc is absent', () => {
    const payload = {
        yrc: [
            '[27730,2000](27730,600,0)烽(28330,600,0)烟(28930,800,0)起',
            '[34310,2000](34310,700,0)遇(35010,600,0)见(35610,700,0)她'
        ].join('\n'),
        ytlrc: '',
        lrc: [
            '[00:26.500]烽烟起',
            '[00:33.080]遇见她'
        ].join('\n'),
        tlyric: [
            '[00:26.500]War smoke rises',
            '[00:33.080]Met her'
        ].join('\n')
    };

    const parsed = parseStructuredLyrics(payload);
    assert.equal(parsed[0].translation, 'War smoke rises');
    assert.equal(parsed[1].translation, 'Met her');
});

test('parseStructuredLyrics degrades to lrc + tlyric when yrc is absent', () => {
    const parsed = parseStructuredLyrics({
        lrc: '[00:05.00]Hello world',
        tlyric: '[00:05.00]你好世界',
        yrc: '',
        ytlrc: ''
    });
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].translation, '你好世界');
    assert.equal(parsed[0].words, undefined);
});

test('buildDisplayLyrics prepends intro dots when line 0 starts after 0:00, emits translations when enabled, and keeps words on primary lines only', () => {
    const introDot = { id: 'intro-dots', time: 0, text: INTRO_DOTS_TEXT, isTranslation: false, isIntro: true };
    const words = [{ time: 1000, duration: 500, text: 'Line 1' }];
    const entries = [
        { id: 0, time: 1000, duration: 500, text: 'Line 1', words, translation: '第一行' },
        { id: 1, time: 2000, text: 'Line 2', translation: '' }
    ];

    const withTr = buildDisplayLyrics(entries, { showTranslation: true });
    assert.deepEqual(withTr, [
        introDot,
        { id: '0', time: 1000, duration: 500, text: 'Line 1', words, isTranslation: false },
        { id: '0-tr', time: 1000, text: '第一行', isTranslation: true },
        { id: '1', time: 2000, text: 'Line 2', isTranslation: false }
    ]);

    const withoutTr = buildDisplayLyrics(entries, { showTranslation: false });
    assert.deepEqual(withoutTr, [
        introDot,
        { id: '0', time: 1000, duration: 500, text: 'Line 1', words, isTranslation: false },
        { id: '1', time: 2000, text: 'Line 2', isTranslation: false }
    ]);

    const withoutWordSync = buildDisplayLyrics(entries, { showTranslation: true, wordSynced: false });
    assert.deepEqual(withoutWordSync, [
        introDot,
        { id: '0', time: 1000, text: 'Line 1', isTranslation: false },
        { id: '0-tr', time: 1000, text: '第一行', isTranslation: true },
        { id: '1', time: 2000, text: 'Line 2', isTranslation: false }
    ]);

    // Starts at 0:00 -> no intro dots
    const immediateStart = [{ id: 0, time: 0, text: 'Immediate', translation: '' }];
    assert.deepEqual(buildDisplayLyrics(immediateStart), [
        { id: '0', time: 0, text: 'Immediate', isTranslation: false }
    ]);

    assert.deepEqual(buildDisplayLyrics([]), []);
});

test('parseTtmlLyrics handles seconds/mm:ss formats, inter-span spaces, entities, translations, and skips roman/bg', () => {
    const ttml = `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
  <body><div>
    <p begin="11.506" end="14.202" ttm:agent="v2">
      <span begin="11.506" end="11.680">I</span> <span begin="11.680" end="12.100">can&apos;t</span>
      <span ttm:role="x-translation" xml:lang="zh-CN">我不能</span>
      <span ttm:role="x-roman">ignored roman</span>
      <span ttm:role="x-bg" begin="12.200" end="13.000">(ooh)</span>
    </p>
    <p begin="00:29.231" end="00:32.723">
      <span begin="00:29.231" end="00:29.692">故</span><span begin="00:29.692" end="00:30.057">事</span>
    </p>
    <p begin="01:02:03.500" end="01:02:05.000">Plain line fallback</p>
  </div></body>
</tt>`;

    const parsed = parseTtmlLyrics(ttml);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0].time, 11506);
    assert.equal(parsed[0].duration, 2696);
    assert.equal(parsed[0].text, "I can't");
    assert.equal(parsed[0].translation, '我不能');
    assert.deepEqual(parsed[0].words, [
        { time: 11506, duration: 174, text: 'I ' },
        { time: 11680, duration: 420, text: "can't" }
    ]);
    assert.equal(parsed[1].time, 29231);
    assert.equal(parsed[1].text, '故事');
    assert.equal(parsed[1].translation, '');
    assert.equal(parsed[2].time, 3723500);
    assert.equal(parsed[2].text, 'Plain line fallback');
    assert.equal(parsed[2].words, undefined);
});

test('parseStructuredLyrics prefers AMLL TTML over YRC/LRC and bridges missing translations from tlyric', () => {
    const parsed = parseStructuredLyrics({
        ttml: `<tt><body><div>
          <p begin="00:10.000" end="00:12.000"><span begin="00:10.000" end="00:11.000">晴</span><span begin="00:11.000" end="00:12.000">天</span><span ttm:role="x-translation" xml:lang="zh-CN">TTML自带翻译</span></p>
          <p begin="00:15.000" end="00:18.000"><span begin="00:15.000" end="00:16.500">Hello</span> <span begin="00:16.500" end="00:18.000">world</span></p>
        </div></body></tt>`,
        yrc: '[10000,2000](10000,2000,0)来自YRC',
        lrc: '[00:10.50]晴天\n[00:15.60]Hello world',
        tlyric: '[00:10.50]来自LRC翻译\n[00:15.60]你好世界'
    });

    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].text, '晴天');
    assert.equal(parsed[0].translation, 'TTML自带翻译');
    assert.equal(parsed[1].text, 'Hello world');
    assert.equal(parsed[1].translation, '你好世界');
    assert.deepEqual(parsed[1].words, [
        { time: 15000, duration: 1500, text: 'Hello ' },
        { time: 16500, duration: 1500, text: 'world' }
    ]);
});

test('isPureInstrumentalLyrics and parseStructuredLyrics treat instrumental-only LRC without AMLL TTML as no lyrics', () => {
    assert.equal(isPureInstrumentalLyrics([{ text: '纯音乐，请欣赏' }]), true);
    assert.equal(isPureInstrumentalLyrics([{ text: '作曲 : 石进' }, { text: '纯音乐，请欣赏' }]), true);
    assert.equal(isPureInstrumentalLyrics([{ text: '作曲 : 石进' }, { text: '真正的第一句歌词' }]), false);
    assert.equal(isPureInstrumentalLyrics([]), false);

    assert.deepEqual(parseStructuredLyrics({
        lrc: '[99:00.00]纯音乐，请欣赏',
        tlyric: '',
        yrc: '',
        ytlrc: '',
        ttml: ''
    }), []);

    assert.deepEqual(parseStructuredLyrics({
        lrc: '{"t":0,"c":[{"tx":"作曲: 石进"}]}\n[00:00.00] 作曲 : 石进\n[99:00.00]纯音乐，请欣赏',
        ttml: ''
    }), []);

    // When AMLL TTML is available, keep AMLL lyrics instead of dropping as instrumental
    const withTtml = parseStructuredLyrics({
        lrc: '[99:00.00]纯音乐，请欣赏',
        ttml: '<tt><body><div><p begin="00:05.000" end="00:08.000"><span begin="00:05.000" end="00:08.000">Vocal</span></p></div></body></tt>'
    });
    assert.equal(withTtml.length, 1);
    assert.equal(withTtml[0].text, 'Vocal');
});
