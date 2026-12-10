export const LYRIC_SETTINGS_KEY = 'mp_lyric_settings';
export const DEFAULT_SHOW_TRANSLATION = true;
export const DEFAULT_WORD_SYNCED = true;
export const DEFAULT_TIME_OFFSET_MS = 0;
export const LYRIC_TIME_OFFSET_STEP_MS = 500;

export function normalizeLyricTimeOffsetMs(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return DEFAULT_TIME_OFFSET_MS;
    }
    const rounded = Math.round(value);
    return rounded === 0 ? 0 : rounded;
}

export function formatLyricTimeOffset(offsetMs) {
    const ms = normalizeLyricTimeOffsetMs(offsetMs);
    if (ms === 0) return '0.0s';
    const sec = Math.abs(ms) / 1000;
    const formatted = Number.isInteger(sec * 10) ? sec.toFixed(1) : String(sec);
    return `${ms > 0 ? '+' : '-'}${formatted}s`;
}

export function normalizeLyricSettings(input) {
    return {
        showTranslation: typeof input?.showTranslation === 'boolean'
            ? input.showTranslation
            : DEFAULT_SHOW_TRANSLATION,
        wordSynced: typeof input?.wordSynced === 'boolean'
            ? input.wordSynced
            : DEFAULT_WORD_SYNCED,
        timeOffsetMs: normalizeLyricTimeOffsetMs(input?.timeOffsetMs)
    };
}
