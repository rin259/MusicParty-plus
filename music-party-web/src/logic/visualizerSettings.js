export const VISUALIZER_SETTINGS_KEY = 'mp_visualizer_settings';
export const VISUALIZER_GAIN_EVENT = 'music-party:visualizer-gain';
export const DEFAULT_VISUALIZER_GAIN = 1;
export const MIN_VISUALIZER_GAIN = 0.4;
export const MAX_VISUALIZER_GAIN = 2.5;

export const VISUALIZER_GAIN_PRESETS = [
    { label: '柔和', gain: 0.6 },
    { label: '标准', gain: 1.0 },
    { label: '增强', gain: 1.5 },
    { label: '强力', gain: 2.0 }
];

export function clampVisualizerGain(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return DEFAULT_VISUALIZER_GAIN;
    const clamped = Math.max(MIN_VISUALIZER_GAIN, Math.min(MAX_VISUALIZER_GAIN, num));
    return Math.round(clamped * 100) / 100;
}

export function normalizeVisualizerSettings(input) {
    return {
        gain: clampVisualizerGain(input?.gain ?? DEFAULT_VISUALIZER_GAIN)
    };
}

let activeGain = null;

function readStoredGain() {
    if (typeof localStorage === 'undefined') return DEFAULT_VISUALIZER_GAIN;
    try {
        const raw = localStorage.getItem(VISUALIZER_SETTINGS_KEY);
        if (!raw) return DEFAULT_VISUALIZER_GAIN;
        return normalizeVisualizerSettings(JSON.parse(raw)).gain;
    } catch {
        return DEFAULT_VISUALIZER_GAIN;
    }
}

export function getVisualizerGain() {
    if (activeGain === null) activeGain = readStoredGain();
    return activeGain;
}

export function setActiveVisualizerGain(gain) {
    const next = clampVisualizerGain(gain);
    const changed = activeGain !== next;
    activeGain = next;
    if (changed && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent(VISUALIZER_GAIN_EVENT, { detail: { gain: next } }));
    }
    return next;
}
