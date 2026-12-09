const TIME_TAG_RE = /\[(\d{2,}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const YRC_LINE_RE = /^\[(\d+),(\d+)\](.*)$/;
const YRC_WORD_RE = /\((\d+),(\d+),\d+\)/g;
const TOKEN_RE = /[a-z0-9']+|[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g;

export const parseLyrics = (lrcString) => {
    if (!lrcString) return [];
    const lines = lrcString.split('\n');
    const entries = [];
    let order = 0;

    for (const rawLine of lines) {
        const matches = [...rawLine.matchAll(TIME_TAG_RE)];
        if (!matches.length) continue;
        const text = rawLine.replace(TIME_TAG_RE, '').trim();
        if (!text) continue;
        for (const match of matches) {
            const min = parseInt(match[1], 10);
            const sec = parseInt(match[2], 10);
            const ms = match[3] ? parseInt(match[3].padEnd(3, '0'), 10) : 0;
            const time = min * 60 * 1000 + sec * 1000 + ms;
            entries.push({ time, text, order: order++ });
        }
    }

    entries.sort((a, b) => (a.time - b.time) || (a.order - b.order));
    return entries.map(({ time, text }, id) => ({ id, time, text }));
};

export function normalizeLyricPayload(payload) {
    if (typeof payload === 'string') {
        return { lrc: payload, tlyric: '', yrc: '', ytlrc: '' };
    }
    if (payload && typeof payload === 'object') {
        return {
            lrc: typeof payload.lrc === 'string' ? payload.lrc : '',
            tlyric: typeof payload.tlyric === 'string' ? payload.tlyric : '',
            yrc: typeof payload.yrc === 'string' ? payload.yrc : '',
            ytlrc: typeof payload.ytlrc === 'string' ? payload.ytlrc : ''
        };
    }
    return { lrc: '', tlyric: '', yrc: '', ytlrc: '' };
}

/**
 * Parses NetEase YRC word-synced lyrics (`[lineStartMs,lineDurationMs](wordStartMs,wordDurMs,style)word...`).
 * Automatically ignores JSON metadata lines and trailing whitespace-only lines.
 */
export function parseYrcLyrics(yrcString) {
    if (!yrcString) return [];
    const entries = [];
    let order = 0;

    for (const raw of yrcString.split('\n')) {
        const line = raw.replace(/\r$/, '');
        const lineMatch = line.match(YRC_LINE_RE);
        if (!lineMatch) continue;
        const time = parseInt(lineMatch[1], 10);
        const duration = parseInt(lineMatch[2], 10);
        const body = lineMatch[3];
        const tagMatches = [...body.matchAll(YRC_WORD_RE)];
        if (!tagMatches.length) continue;

        const words = [];
        for (let i = 0; i < tagMatches.length; i++) {
            const m = tagMatches[i];
            const textStart = m.index + m[0].length;
            const textEnd = i + 1 < tagMatches.length ? tagMatches[i + 1].index : body.length;
            const wordText = body.slice(textStart, textEnd);
            if (!wordText) continue;
            words.push({
                time: parseInt(m[1], 10),
                duration: parseInt(m[2], 10),
                text: wordText
            });
        }

        const text = words.map(w => w.text).join('').trim();
        if (!text) continue;
        entries.push({ time, duration, text, words, order: order++ });
    }

    entries.sort((a, b) => (a.time - b.time) || (a.order - b.order));
    return entries.map(({ time, duration, text, words }, id) => ({ id, time, duration, text, words }));
}

export function computeWordProgress(word, currentTimeMs) {
    const start = Number(word?.time) || 0;
    const duration = Number(word?.duration) || 0;
    if (currentTimeMs < start) return 0;
    if (duration <= 0) return 1;
    return Math.min(1, (currentTimeMs - start) / duration);
}

export function isWordLit(word, currentTimeMs) {
    const start = Number(word?.time) || 0;
    return (Number(currentTimeMs) || 0) >= start;
}

/**
 * Shared exact-match-first alignment: aligns `translationLrc` lines onto `targets`
 * (`[{ time }]`) using exact millisecond equality first, then a bounded tolerance
 * fallback without stealing lines already matched.
 */
function alignTranslationsExactFirst(targets, translationLrc, toleranceMs = 150) {
    const matched = new Array(targets.length).fill('');
    if (!targets.length || !translationLrc) return matched;

    const translations = parseLyrics(translationLrc).filter(item => item.text !== '//');
    if (!translations.length) return matched;

    const timeBuckets = new Map();
    targets.forEach((line, idx) => {
        if (!timeBuckets.has(line.time)) timeBuckets.set(line.time, []);
        timeBuckets.get(line.time).push(idx);
    });

    const usedTr = new Array(translations.length).fill(false);

    // Phase 1: Exact timestamp match first
    translations.forEach((tr, ti) => {
        const bucket = timeBuckets.get(tr.time);
        if (!bucket) return;
        const targetIdx = bucket.find(oi => !matched[oi]);
        if (targetIdx !== undefined) {
            matched[targetIdx] = tr.text;
        } else {
            const lastIdx = bucket[bucket.length - 1];
            matched[lastIdx] = matched[lastIdx] ? `${matched[lastIdx]}\n${tr.text}` : tr.text;
        }
        usedTr[ti] = true;
    });

    // Phase 2: Bounded tolerance fallback only for unmatched translations
    translations.forEach((tr, ti) => {
        if (usedTr[ti]) return;
        let minAnyDiff = Infinity;
        for (const orig of targets) {
            const diff = Math.abs(orig.time - tr.time);
            if (diff < minAnyDiff) minAnyDiff = diff;
        }
        if (minAnyDiff > toleranceMs) return;

        for (let oi = 0; oi < targets.length; oi++) {
            if (Math.abs(targets[oi].time - tr.time) === minAnyDiff && !matched[oi]) {
                matched[oi] = tr.text;
                break;
            }
        }
    });

    return matched;
}

/**
 * Aligns original LRC lines with translated `tlyric` lines using exact-timestamp
 * matching first, falling back to a bounded tolerance window only for translations
 * that had no exact match and whose nearest original line is still unmatched.
 */
export function parseLyricsWithTranslation(lrcString, tlyricString = '', { toleranceMs = 150 } = {}) {
    const originals = parseLyrics(lrcString);
    if (!originals.length) return [];

    const matched = alignTranslationsExactFirst(originals, tlyricString, toleranceMs);
    return originals.map((line, i) => ({
        id: line.id,
        time: line.time,
        text: line.text,
        translation: matched[i]
    }));
}

function tokenizeText(str) {
    const normalized = (str || '')
        .toLowerCase()
        .replace(/[\u2018\u2019\u02bc`]/g, "'");
    return normalized.match(TOKEN_RE) || [];
}

function textSimilarity(a, b) {
    const ta = tokenizeText(a);
    const tb = tokenizeText(b);
    if (!ta.length || !tb.length) return 0;
    if (ta.join(' ') === tb.join(' ')) return 1;

    const counts = new Map();
    for (const tok of ta) counts.set(tok, (counts.get(tok) || 0) + 1);
    let intersection = 0;
    for (const tok of tb) {
        const count = counts.get(tok) || 0;
        if (count > 0) {
            intersection++;
            counts.set(tok, count - 1);
        }
    }
    return (2 * intersection) / (ta.length + tb.length);
}

/**
 * Bridges line-level `tlyric` onto `yrcLines` through `lrc`: `lrc` and `tlyric` share an
 * exact timeline, while `yrc` and `lrc` share lyric text with an arbitrary global offset.
 */
function bridgeTlyricToYrc(yrcLines, lrcString, tlyricString, matched, toleranceMs) {
    const lrcWithTr = parseLyricsWithTranslation(lrcString, tlyricString, { toleranceMs });
    if (!lrcWithTr.some(item => item.translation)) return;

    const lrcByKey = new Map();
    lrcWithTr.forEach((item, idx) => {
        const key = tokenizeText(item.text).join(' ');
        if (!key) return;
        if (!lrcByKey.has(key)) lrcByKey.set(key, []);
        lrcByKey.get(key).push(idx);
    });

    const offsets = [];
    for (const y of yrcLines) {
        const key = tokenizeText(y.text).join(' ');
        const bucket = lrcByKey.get(key);
        if (bucket && bucket.length === 1) {
            offsets.push(y.time - lrcWithTr[bucket[0]].time);
        }
    }
    offsets.sort((a, b) => a - b);
    const medianOffset = offsets.length ? offsets[Math.floor(offsets.length / 2)] : 0;

    let cursor = 0;
    for (let yi = 0; yi < yrcLines.length; yi++) {
        const y = yrcLines[yi];
        let bestIdx = -1;
        let bestScore = -1;
        for (let j = cursor; j < lrcWithTr.length; j++) {
            const candidate = lrcWithTr[j];
            const adjustedYTime = y.time - medianOffset;
            if (candidate.time - adjustedYTime > 6000) break;
            const timeDiff = Math.abs(adjustedYTime - candidate.time);
            if (timeDiff > 5000) continue;
            const sim = textSimilarity(y.text, candidate.text);
            if (sim >= 0.65) {
                const score = sim * 10 - timeDiff / 1000;
                if (score > bestScore) {
                    bestScore = score;
                    bestIdx = j;
                }
            }
        }
        if (bestIdx >= 0) {
            cursor = bestIdx + 1;
            if (!matched[yi] && lrcWithTr[bestIdx].translation) {
                matched[yi] = lrcWithTr[bestIdx].translation;
            }
        }
    }
}

/**
 * Parses structured NetEase lyrics (`{ lrc, tlyric, yrc, ytlrc }` or legacy string).
 * Prefers word-synced `yrc` aligned with `ytlrc` (falling back / gap-filling via `yrc -> lrc -> tlyric`),
 * and degrades cleanly to line-synced `lrc + tlyric` when `yrc` is absent.
 */
export function parseStructuredLyrics(payload, { toleranceMs = 150 } = {}) {
    const { lrc, tlyric, yrc, ytlrc } = normalizeLyricPayload(payload);
    const yrcLines = parseYrcLyrics(yrc);
    if (!yrcLines.length) {
        return parseLyricsWithTranslation(lrc, tlyric, { toleranceMs });
    }

    const matched = alignTranslationsExactFirst(yrcLines, ytlrc, toleranceMs);
    const hasMissingTranslation = matched.some(item => !item);
    if (hasMissingTranslation && lrc && tlyric) {
        bridgeTlyricToYrc(yrcLines, lrc, tlyric, matched, toleranceMs);
    }

    return yrcLines.map((line, i) => ({
        id: line.id,
        time: line.time,
        duration: line.duration,
        text: line.text,
        words: line.words,
        translation: matched[i]
    }));
}

export function buildDisplayLyrics(entries, { showTranslation = true, wordSynced = true } = {}) {
    if (!Array.isArray(entries) || entries.length === 0) return [];
    const result = [];
    for (const entry of entries) {
        const orig = {
            id: String(entry.id),
            time: entry.time,
            text: entry.text,
            isTranslation: false
        };
        if (wordSynced && Array.isArray(entry.words) && entry.words.length > 0) {
            orig.words = entry.words;
            orig.duration = entry.duration;
        }
        result.push(orig);
        if (showTranslation && entry.translation) {
            result.push({
                id: `${entry.id}-tr`,
                time: entry.time,
                text: entry.translation,
                isTranslation: true
            });
        }
    }
    return result;
}
