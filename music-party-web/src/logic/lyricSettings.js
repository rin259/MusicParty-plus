export const LYRIC_SETTINGS_KEY = 'mp_lyric_settings';
export const DEFAULT_SHOW_TRANSLATION = true;

export function normalizeLyricSettings(input) {
    return {
        showTranslation: typeof input?.showTranslation === 'boolean'
            ? input.showTranslation
            : DEFAULT_SHOW_TRANSLATION
    };
}
