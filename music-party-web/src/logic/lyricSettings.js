export const LYRIC_SETTINGS_KEY = 'mp_lyric_settings';
export const DEFAULT_SHOW_TRANSLATION = true;
export const DEFAULT_WORD_SYNCED = true;

export function normalizeLyricSettings(input) {
    return {
        showTranslation: typeof input?.showTranslation === 'boolean'
            ? input.showTranslation
            : DEFAULT_SHOW_TRANSLATION,
        wordSynced: typeof input?.wordSynced === 'boolean'
            ? input.wordSynced
            : DEFAULT_WORD_SYNCED
    };
}
