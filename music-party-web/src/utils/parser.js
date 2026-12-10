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
        return { lrc: payload, tlyric: '', yrc: '', ytlrc: '', ttml: '' };
    }
    if (payload && typeof payload === 'object') {
        return {
            lrc: typeof payload.lrc === 'string' ? payload.lrc : '',
            tlyric: typeof payload.tlyric === 'string' ? payload.tlyric : '',
            yrc: typeof payload.yrc === 'string' ? payload.yrc : '',
            ytlrc: typeof payload.ytlrc === 'string' ? payload.ytlrc : '',
            ttml: typeof payload.ttml === 'string' ? payload.ttml : ''
        };
    }
    return { lrc: '', tlyric: '', yrc: '', ytlrc: '', ttml: '' };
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

const TTML_P_RE = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
const TTML_SPAN_OR_TEXT_RE = /<(\/?)span\b([^>]*)(\/?)>|([^<]+)/gi;
const XML_ATTR_RE = /([a-zA-Z0-9:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function decodeXmlEntities(str) {
    if (!str || !str.includes('&')) return str || '';
    return str
        .replace(/&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#(\d+);/g, (_, code) => {
            const cp = parseInt(code, 10);
            return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
        })
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
            const cp = parseInt(hex, 16);
            return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
        })
        .replace(/&amp;/g, '&');
}

function parseXmlAttributes(attrText) {
    const attrs = {};
    if (!attrText) return attrs;
    XML_ATTR_RE.lastIndex = 0;
    let m;
    while ((m = XML_ATTR_RE.exec(attrText)) !== null) {
        attrs[m[1]] = decodeXmlEntities(m[2] ?? m[3] ?? '');
    }
    return attrs;
}

function parseTtmlTimeMs(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim().replace(/s$/i, '');
    if (!trimmed) return null;
    const parts = trimmed.split(':');
    let seconds = 0;
    if (parts.length === 1) {
        seconds = Number(parts[0]);
    } else if (parts.length === 2) {
        const min = Number(parts[0]);
        const sec = Number(parts[1]);
        if (!Number.isFinite(min) || !Number.isFinite(sec)) return null;
        seconds = min * 60 + sec;
    } else if (parts.length === 3) {
        const hr = Number(parts[0]);
        const min = Number(parts[1]);
        const sec = Number(parts[2]);
        if (!Number.isFinite(hr) || !Number.isFinite(min) || !Number.isFinite(sec)) return null;
        seconds = hr * 3600 + min * 60 + sec;
    } else {
        return null;
    }
    if (!Number.isFinite(seconds) || seconds < 0) return null;
    return Math.round(seconds * 1000);
}

/**
 * Parses Apple Music / AMLL TTML word- or line-synced lyrics.
 * Supports `ss.mmm`, `mm:ss.mmm`, and `hh:mm:ss.mmm` timestamps, preserves spaces between
 * timed `<span>` tokens, extracts `ttm:role="x-translation"`, and skips `x-roman` and `x-bg`.
 */
export function parseTtmlLyrics(ttmlString) {
    if (!ttmlString || typeof ttmlString !== 'string') return [];
    const entries = [];
    let order = 0;

    TTML_P_RE.lastIndex = 0;
    let pMatch;
    while ((pMatch = TTML_P_RE.exec(ttmlString)) !== null) {
        const pAttrs = parseXmlAttributes(pMatch[1]);
        const time = parseTtmlTimeMs(pAttrs.begin);
        if (time === null) continue;
        const endMs = parseTtmlTimeMs(pAttrs.end);
        const duration = endMs !== null ? Math.max(0, endMs - time) : 0;
        const inner = pMatch[2] || '';

        const words = [];
        const plainChunks = [];
        const stack = [];
        let pendingGap = '';
        let translation = '';
        let translationLang = '';

        TTML_SPAN_OR_TEXT_RE.lastIndex = 0;
        let token;
        while ((token = TTML_SPAN_OR_TEXT_RE.exec(inner)) !== null) {
            if (token[4] !== undefined) {
                const decoded = decodeXmlEntities(token[4]);
                if (!decoded) continue;

                const top = stack[stack.length - 1];
                if (!top) {
                    if (/^\s+$/.test(decoded)) {
                        if (words.length > 0) pendingGap += ' ';
                    } else {
                        plainChunks.push(decoded);
                    }
                    continue;
                }
                if (top.kind === 'ignore') continue;
                top.text += decoded;
                continue;
            }

            const isClosing = token[1] === '/';
            const isSelfClosing = token[3] === '/';
            if (!isClosing) {
                const attrs = parseXmlAttributes(token[2]);
                const parent = stack[stack.length - 1];
                const role = (attrs['ttm:role'] || '').toLowerCase();
                let frame;
                if ((parent && parent.kind === 'ignore') || role === 'x-roman' || role === 'x-bg') {
                    frame = { kind: 'ignore', text: '' };
                } else if (role === 'x-translation' || (parent && parent.kind === 'translation')) {
                    frame = {
                        kind: 'translation',
                        lang: attrs['xml:lang'] || attrs.lang || parent?.lang || '',
                        text: ''
                    };
                } else {
                    const spanStart = parseTtmlTimeMs(attrs.begin);
                    if (spanStart !== null && (!parent || parent.kind !== 'translation')) {
                        const spanEnd = parseTtmlTimeMs(attrs.end);
                        frame = {
                            kind: 'word',
                            time: spanStart,
                            duration: spanEnd !== null ? Math.max(0, spanEnd - spanStart) : 0,
                            text: ''
                        };
                    } else {
                        frame = { kind: 'plain', text: '' };
                    }
                }
                if (!isSelfClosing) {
                    stack.push(frame);
                }
            } else if (stack.length > 0) {
                const popped = stack.pop();
                if (popped.kind === 'word') {
                    if (popped.text) {
                        if (pendingGap && words.length > 0) {
                            words[words.length - 1].text += pendingGap;
                        }
                        pendingGap = '';
                        words.push({
                            time: popped.time,
                            duration: popped.duration,
                            text: popped.text
                        });
                    }
                } else if (popped.kind === 'translation') {
                    const cleaned = popped.text.replace(/\s+/g, ' ').trim();
                    if (cleaned && !/^\/\/+$/.test(cleaned)) {
                        const isZh = /^zh/i.test(popped.lang || '');
                        const prevIsZh = /^zh/i.test(translationLang);
                        if (!translation || (isZh && !prevIsZh)) {
                            translation = cleaned;
                            translationLang = popped.lang || '';
                        }
                    }
                } else if (popped.kind === 'plain' && popped.text) {
                    if (stack.length === 0) {
                        plainChunks.push(popped.text);
                    } else {
                        stack[stack.length - 1].text += popped.text;
                    }
                }
            }
        }

        const text = words.length > 0
            ? words.map(w => w.text).join('').trim()
            : plainChunks.join('').replace(/\s+/g, ' ').trim();
        if (!text) continue;

        const entry = { time, duration, text, translation, order: order++ };
        if (words.length > 0) {
            entry.words = words;
        }
        entries.push(entry);
    }

    entries.sort((a, b) => (a.time - b.time) || (a.order - b.order));
    return entries.map(({ time, duration, text, words, translation }, id) => {
        const line = { id, time, duration, text, translation };
        if (words && words.length > 0) {
            line.words = words;
        }
        return line;
    });
}

export const INTRO_DOTS_TEXT = '· · ·';
const PURE_MUSIC_LINE_RE = /^纯音乐\s*[，,]\s*请欣赏[。.]?$/;
const CREDIT_LINE_RE = /^(?:作词|作曲|编曲|制作人?|混音|母带|原唱|演唱|演奏|钢琴|吉他|监制|出品|策划|文案|统筹|发行|词|曲)\s*[:：]/;

export function isPureInstrumentalLyrics(lines) {
    if (!Array.isArray(lines) || lines.length === 0) return false;
    let hasPureMusicMarker = false;
    for (const line of lines) {
        const text = (line?.text || '').trim();
        if (!text) continue;
        if (PURE_MUSIC_LINE_RE.test(text)) {
            hasPureMusicMarker = true;
            continue;
        }
        if (CREDIT_LINE_RE.test(text)) {
            continue;
        }
        return false;
    }
    return hasPureMusicMarker;
}

/**
 * Parses structured lyrics (`{ lrc, tlyric, yrc, ytlrc, ttml }` or legacy string).
 * Priority: AMLL/Apple `ttml` > NetEase word-synced `yrc` > line-synced `lrc`.
 * Missing line translations are gap-filled via `lrc -> tlyric`.
 */
export function parseStructuredLyrics(payload, { toleranceMs = 150 } = {}) {
    const { lrc, tlyric, yrc, ytlrc, ttml } = normalizeLyricPayload(payload);
    const ttmlLines = parseTtmlLyrics(ttml);
    if (ttmlLines.length > 0) {
        const matched = ttmlLines.map(line => line.translation || '');
        if (matched.some(item => !item) && lrc && tlyric) {
            bridgeTlyricToYrc(ttmlLines, lrc, tlyric, matched, toleranceMs);
        }
        return ttmlLines.map((line, i) => {
            const item = {
                id: line.id,
                time: line.time,
                duration: line.duration,
                text: line.text,
                translation: matched[i] || ''
            };
            if (Array.isArray(line.words) && line.words.length > 0) {
                item.words = line.words;
            }
            return item;
        });
    }

    const yrcLines = parseYrcLyrics(yrc);
    if (!yrcLines.length) {
        const lrcLines = parseLyricsWithTranslation(lrc, tlyric, { toleranceMs });
        return isPureInstrumentalLyrics(lrcLines) ? [] : lrcLines;
    }
    if (isPureInstrumentalLyrics(yrcLines)) {
        return [];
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

export function buildDisplayLyrics(entries, { showTranslation = true, wordSynced = true, includeIntro = true } = {}) {
    if (!Array.isArray(entries) || entries.length === 0) return [];
    const result = [];
    if (includeIntro && (Number(entries[0]?.time) || 0) > 0) {
        result.push({
            id: 'intro-dots',
            time: 0,
            text: INTRO_DOTS_TEXT,
            isTranslation: false,
            isIntro: true
        });
    }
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
