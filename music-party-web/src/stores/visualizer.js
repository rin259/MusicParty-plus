import { ref, onScopeDispose } from 'vue';
import { defineStore } from 'pinia';
import {
    VISUALIZER_SETTINGS_KEY,
    normalizeVisualizerSettings,
    setActiveVisualizerGain
} from '../logic/visualizerSettings.js';

function readSettings() {
    try {
        return normalizeVisualizerSettings(JSON.parse(localStorage.getItem(VISUALIZER_SETTINGS_KEY)));
    } catch {
        return normalizeVisualizerSettings();
    }
}

export const useVisualizerStore = defineStore('visualizer', () => {
    const settings = ref(readSettings());
    const activeGain = ref(setActiveVisualizerGain(settings.value.gain));

    function preview(input) {
        const next = normalizeVisualizerSettings(input);
        activeGain.value = setActiveVisualizerGain(next.gain);
        return next;
    }

    function cancel() {
        activeGain.value = setActiveVisualizerGain(settings.value.gain);
    }

    function save(input) {
        const next = normalizeVisualizerSettings(input);
        activeGain.value = setActiveVisualizerGain(next.gain);
        try {
            localStorage.setItem(VISUALIZER_SETTINGS_KEY, JSON.stringify(next));
            settings.value = next;
            return true;
        } catch {
            return false;
        }
    }

    if (typeof window !== 'undefined') {
        const onStorage = (event) => {
            if (event.key !== VISUALIZER_SETTINGS_KEY && event.key !== null) return;
            settings.value = readSettings();
            activeGain.value = setActiveVisualizerGain(settings.value.gain);
        };
        window.addEventListener('storage', onStorage);
        onScopeDispose(() => window.removeEventListener('storage', onStorage));
    }

    return { settings, activeGain, preview, cancel, save };
});
