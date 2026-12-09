import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useWindowSize } from '@vueuse/core';
import { useWallpaperStore } from '../stores/wallpaper.js';
import { isAndroidImmersiveHost } from '../logic/androidShell.js';
import {
    isBedsideActive,
    isBedsideViewport,
    isMobileUserAgent,
    isPortraitWallpaperActive,
    shouldShowFullscreenButton
} from '../logic/bedsideMode.js';

function readFullscreenElement() {
    if (typeof document === 'undefined') return null;
    return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function readFullscreenSupported() {
    if (typeof document === 'undefined') return false;
    const root = document.documentElement;
    const enabled = Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled);
    const hasRequest = Boolean(
        root && (typeof root.requestFullscreen === 'function' || typeof root.webkitRequestFullscreen === 'function')
    );
    return enabled && hasRequest;
}

function readStandalone() {
    if (typeof window === 'undefined') return false;
    if (isAndroidImmersiveHost()) return true;
    const mqStandalone = window.matchMedia?.('(display-mode: standalone)')?.matches;
    const mqFullscreen = window.matchMedia?.('(display-mode: fullscreen)')?.matches;
    const iosStandalone = typeof navigator !== 'undefined' && navigator.standalone === true;
    return Boolean(mqStandalone || mqFullscreen || iosStandalone);
}

export function useBedsideMode() {
    const wallpaper = useWallpaperStore();
    const { width, height } = useWindowSize();

    // Re-evaluate UA on viewport changes so DevTools device emulation switches take effect live.
    const isMobileDevice = computed(() => {
        void width.value;
        void height.value;
        return isMobileUserAgent();
    });

    const isLandscape = computed(() => width.value > height.value);
    const isBedsideEligible = computed(() => isBedsideViewport(width.value, height.value));

    const isBedside = computed(() => isBedsideActive({
        wallpaperActive: wallpaper.active,
        width: width.value,
        height: height.value
    }));

    const isPortraitWallpaper = computed(() => isPortraitWallpaperActive({
        wallpaperActive: wallpaper.active,
        width: width.value,
        height: height.value
    }));

    const fullscreenSupported = ref(readFullscreenSupported());
    const isFullscreen = ref(Boolean(readFullscreenElement()));
    const isStandalone = ref(readStandalone());

    const syncFullscreen = () => {
        fullscreenSupported.value = readFullscreenSupported();
        isFullscreen.value = Boolean(readFullscreenElement());
        isStandalone.value = readStandalone();
    };

    const showFullscreenButton = computed(() => shouldShowFullscreenButton({
        isBedside: isBedside.value,
        isMobileDevice: isMobileDevice.value,
        fullscreenSupported: fullscreenSupported.value,
        isFullscreen: isFullscreen.value,
        isStandalone: isStandalone.value
    }));

    const enterFullscreen = () => {
        if (typeof document === 'undefined' || !readFullscreenSupported() || readFullscreenElement()) return;
        const root = document.documentElement;
        try {
            const req = root.requestFullscreen?.() ?? root.webkitRequestFullscreen?.();
            if (req && typeof req.catch === 'function') {
                req.catch(() => {});
            }
        } catch {
            // Ignore browser rejections when activation window is unavailable.
        }
    };

    const exitFullscreen = () => {
        if (typeof document === 'undefined' || !readFullscreenElement()) return;
        try {
            const res = document.exitFullscreen?.() ?? document.webkitExitFullscreen?.();
            if (res && typeof res.catch === 'function') {
                res.catch(() => {});
            }
        } catch {
            // Ignore exit errors.
        }
    };

    onMounted(() => {
        syncFullscreen();
        if (typeof document !== 'undefined') {
            document.addEventListener('fullscreenchange', syncFullscreen);
            document.addEventListener('webkitfullscreenchange', syncFullscreen);
        }
    });

    onUnmounted(() => {
        if (typeof document !== 'undefined') {
            document.removeEventListener('fullscreenchange', syncFullscreen);
            document.removeEventListener('webkitfullscreenchange', syncFullscreen);
        }
    });

    return {
        width,
        height,
        isMobileDevice,
        isLandscape,
        isBedsideEligible,
        isBedside,
        isPortraitWallpaper,
        fullscreenSupported,
        isFullscreen,
        isStandalone,
        showFullscreenButton,
        enterFullscreen,
        exitFullscreen
    };
}
