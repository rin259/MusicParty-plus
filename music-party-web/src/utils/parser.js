const TIME_TAG_RE = /\[(\d{2,}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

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
        return { lrc: payload, tlyric: '' };
    }
    if (payload && typeof payload === 'object') {
        return {
            lrc: typeof payload.lrc === 'string' ? payload.lrc : '',
            tlyric: typeof payload.tlyric === 'string' ? payload.tlyric : ''
        };
    }
    return { lrc: '', tlyric: '' };
}

/**
 * Aligns original LRC lines with translated `tlyric` lines using exact-timestamp
 * matching first, falling back to a bounded tolerance window only for translations
 * that had no exact match and whose nearest original line is still unmatched.
 */
export function parseLyricsWithTranslation(lrcString, tlyricString = '', { toleranceMs = 150 } = {}) {
    const originals = parseLyrics(lrcString);
    if (!originals.length) return [];

    const translations = parseLyrics(tlyricString).filter(item => item.text !== '//');
    const matched = new Array(originals.length).fill('');

    if (translations.length) {
        const timeBuckets = new Map();
        originals.forEach((line, idx) => {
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
            for (const orig of originals) {
                const diff = Math.abs(orig.time - tr.time);
                if (diff < minAnyDiff) minAnyDiff = diff;
            }
            if (minAnyDiff > toleranceMs) return;

            for (let oi = 0; oi < originals.length; oi++) {
                if (Math.abs(originals[oi].time - tr.time) === minAnyDiff && !matched[oi]) {
                    matched[oi] = tr.text;
                    break;
                }
            }
        });
    }

    return originals.map((line, i) => ({
        id: line.id,
        time: line.time,
        text: line.text,
        translation: matched[i]
    }));
}

export function buildDisplayLyrics(entries, { showTranslation = true } = {}) {
    if (!Array.isArray(entries) || entries.length === 0) return [];
    const result = [];
    for (const entry of entries) {
        result.push({
            id: String(entry.id),
            time: entry.time,
            text: entry.text,
            isTranslation: false
        });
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
