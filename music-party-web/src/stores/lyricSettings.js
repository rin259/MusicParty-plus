import { ref, onScopeDispose } from 'vue';
import { defineStore } from 'pinia';
import { LYRIC_SETTINGS_KEY, normalizeLyricSettings } from '../logic/lyricSettings.js';

function readSettings() {
    try {
        return normalizeLyricSettings(JSON.parse(localStorage.getItem(LYRIC_SETTINGS_KEY)));
    } catch {
        return normalizeLyricSettings();
    }
}

export const useLyricSettingsStore = defineStore('lyricSettings', () => {
    const settings = ref(readSettings());
    const showTranslation = ref(settings.value.showTranslation);

    function preview(input) {
        const next = normalizeLyricSettings(input);
        showTranslation.value = next.showTranslation;
        return next;
    }

    function cancel() {
        showTranslation.value = settings.value.showTranslation;
    }

    function save(input) {
        const next = normalizeLyricSettings(input);
        showTranslation.value = next.showTranslation;
        try {
            localStorage.setItem(LYRIC_SETTINGS_KEY, JSON.stringify(next));
            settings.value = next;
            return true;
        } catch {
            return false;
        }
    }

    if (typeof window !== 'undefined') {
        const onStorage = (event) => {
            if (event.key !== LYRIC_SETTINGS_KEY && event.key !== null) return;
            settings.value = readSettings();
            showTranslation.value = settings.value.showTranslation;
        };
        window.addEventListener('storage', onStorage);
        onScopeDispose(() => window.removeEventListener('storage', onStorage));
    }

    return { settings, showTranslation, preview, cancel, save };
});
