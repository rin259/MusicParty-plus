import { APPEARANCE_IDS, APPEARANCES, APPEARANCE_KEY, APPEARANCE_BOOT_KEY, DEFAULT_APPEARANCE, FONT_SLOTS, buildFontStack, normalizeAppearance, buildTheme } from './theme.js';
import { loadFontSource } from './onlineFonts.js';
import { syncAndroidSystemBars } from './androidShell.js';

let active = null;

/**
 * 外观有两层：class 只能表达「版式差异」（圆角、填充修饰），凡是要动 CSS 变量的
 * 都得走 inline important —— runtime 自己也是把 token 写进 inline 的，同层永远
 * 输给它，只有 important 的 inline 才压得住。所以键与值都放在 theme.js 的
 * APPEARANCES 表里，这里只负责套用与撤除。
 */
const appearanceKeys = Object.values(APPEARANCES).flatMap(spec =>
    [...Object.keys(spec.light || {}), ...Object.keys(spec.dark || {}), ...Object.keys(spec.accent || {})]);

/** 撤除所有外观可能写过的变量。必须跑在 token 重写之前，否则连刚写的 token 一起清掉。 */
const clearAppearanceTokens = (root) => {
    for (const key of appearanceKeys) root.style.removeProperty(`--${key}`);
};

const applyAppearanceTokens = (root, appearance, mode) => {
    const spec = APPEARANCES[appearance];
    if (!spec?.light) return;
    const pairs = { ...spec.accent, ...spec[mode === 'dark' ? 'dark' : 'light'] };
    for (const [key, value] of Object.entries(pairs)) {
        // accent-text 分模式，其余是单值
        const resolved = typeof value === 'string' ? value : value[mode === 'dark' ? 'dark' : 'light'];
        if (resolved) root.style.setProperty(`--${key}`, resolved, 'important');
    }
};

const applyAppearanceClass = (root, appearance) => {
    // 测试里的假 classList 未必可迭代，直接按已知外观清，再挂当前这一个。
    for (const id of APPEARANCE_IDS) root.classList.remove(`appearance-${id}`);
    if (appearance && appearance !== 'standard') root.classList.add(`appearance-${appearance}`);
};
export function createThemeRuntime({ win, doc, storage, loadSource = loadFontSource }) {
    const media = win.matchMedia?.('(prefers-color-scheme: dark)');
    const listeners = new Set();
    let persistenceError = '';
    const read = () => {
        try {
            const raw = storage?.getItem(APPEARANCE_KEY);
            if (raw) return normalizeAppearance(JSON.parse(raw));
            const mode = storage?.getItem('mp_theme');
            return normalizeAppearance({ ...DEFAULT_APPEARANCE, mode: ['light', 'dark'].includes(mode) ? mode : 'system' });
        } catch { return normalizeAppearance(); }
    };
    let committed = read(), current = committed, palette;
    let monetAccent = null;
    let fontLoadSeq = 0;
    const writeBootCache = (pref) => {
        try {
            const lightTheme = buildTheme(pref, 'light');
            storage?.setItem(APPEARANCE_BOOT_KEY, JSON.stringify({
                preference: JSON.stringify(pref), mode: pref.mode,
                light: lightTheme.tokens,
                dark: buildTheme(pref, 'dark').tokens,
                fonts: lightTheme.fonts
            }));
        } catch { /* Optional pre-paint cache must not invalidate a saved preference. */ }
    };
    const ensureFonts = (sources, seq) => {
        if (!sources || typeof loadSource !== 'function') return;
        for (const slot of FONT_SLOTS) {
            const src = sources[slot];
            if (!src) continue;
            Promise.resolve(loadSource(src, { doc })).then((resolvedFamily) => {
                if (seq !== fontLoadSeq || !resolvedFamily) return;
                const activeSource = current.fonts?.sources?.[slot];
                if (!activeSource || activeSource.provider !== src.provider || activeSource.id !== src.id) return;
                if (resolvedFamily !== activeSource.family) {
                    activeSource.family = resolvedFamily;
                    const stack = buildFontStack(resolvedFamily, slot);
                    palette = { ...palette, fonts: { ...palette.fonts, [slot]: stack } };
                    doc.documentElement.style.setProperty(`--font-${slot}`, stack);
                    const committedSource = committed.fonts?.sources?.[slot];
                    if (committedSource && committedSource.provider === src.provider && committedSource.id === src.id && !persistenceError) {
                        committedSource.family = resolvedFamily;
                        try {
                            storage?.setItem(APPEARANCE_KEY, JSON.stringify(committed));
                            writeBootCache(committed);
                        } catch { /* ignore */ }
                    }
                }
                win.dispatchEvent(new win.CustomEvent('music-party:theme-change', { detail: palette }));
            }).catch(() => {});
        }
    };
    const apply = (reason) => {
        // The glass renderer observes palette mutations on <html>. A mask-only
        // change on <body> needs neither a WebGL redraw nor a palette rebuild.
        (doc.body?.style || doc.documentElement.style).setProperty('--glass-face', String((100 - current.glassTransparency) / 100));
        const mode = ['light', 'dark'].includes(current.mode)
            ? current.mode : (media?.matches ? 'dark' : 'light');
        palette = buildTheme(current, mode, current.source === 'monet' ? monetAccent : null);
        const root = doc.documentElement;
        root.classList.toggle('dark', mode === 'dark');
        applyAppearanceClass(root, current.appearance);
        root.dataset.theme = mode;
        root.style.colorScheme = mode;
        // 顺序要紧：先撤外观 → 重写 token → 再套外观，外观才盖得住刚写的 inline
        clearAppearanceTokens(root);
        for (const [key, rgb] of Object.entries(palette.tokens)) root.style.setProperty(`--${key}`, rgb.join(' '));
        applyAppearanceTokens(root, current.appearance, mode);
        if (palette.fonts) {
            root.style.setProperty('--font-sans', palette.fonts.sans);
            root.style.setProperty('--font-mono', palette.fonts.mono);
            root.style.setProperty('--font-lyric', palette.fonts.lyric);
        }
        const seq = ++fontLoadSeq;
        if (palette.fontSources && Object.keys(palette.fontSources).length) {
            ensureFonts(palette.fontSources, seq);
        }
        for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute('content', palette.background);
        root.dataset.accent = palette.accent.join(' ');
        syncAndroidSystemBars(win, doc);
        const snapshot = getSnapshot();
        for (const fn of listeners) fn(snapshot, reason);
        win.dispatchEvent(new win.CustomEvent('music-party:theme-change', { detail: palette }));
    };
    const getSnapshot = () => ({ appearance: normalizeAppearance(current), committed: normalizeAppearance(committed), palette, monetAccent, persistenceError });
    const preview = prefs => { current = normalizeAppearance(prefs); apply('preview'); };
    const save = (prefs = current) => {
        current = normalizeAppearance(prefs);
        try {
            if (!storage) throw new Error('storage unavailable');
            storage.setItem(APPEARANCE_KEY, JSON.stringify(current));
            // The new preference supersedes the legacy two-state toggle.
            storage.removeItem('mp_theme');
            persistenceError = '';
            committed = normalizeAppearance(current);
        } catch { persistenceError = '浏览器禁止保存设置；本次页面内仍然有效，刷新后可能丢失。'; }
        if (!persistenceError) {
            // Pre-paint cache is derived data, not a second source of truth.
            // Cache both modes; never persist a remote cover URL or extracted art.
            writeBootCache(current);
        }
        apply('save');
        return !persistenceError;
    };
    const cancel = () => { current = normalizeAppearance(committed); apply('cancel'); };
    const setMonetAccent = value => {
        const next = value ? normalizeAppearance({ accent: value }).accent : null;
        if (next === monetAccent) return;
        monetAccent = next;
        if (current.source === 'monet') apply('monet');
    };
    const systemChanged = () => { if (current.mode === 'system') apply('system'); };
    const storageChanged = event => {
        if (event.key !== APPEARANCE_KEY && event.key !== null) return;
        committed = read(); current = committed; apply('storage');
    };
    if (media?.addEventListener) media.addEventListener('change', systemChanged);
    else media?.addListener?.(systemChanged);
    win.addEventListener('storage', storageChanged);
    apply('initial');
    return {
        getSnapshot, getPalette: () => palette, preview, save, cancel, setMonetAccent,
        subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
        dispose() {
            if (media?.removeEventListener) media.removeEventListener('change', systemChanged);
            else media?.removeListener?.(systemChanged);
            win.removeEventListener('storage', storageChanged); listeners.clear();
        }
    };
}
export function getThemeRuntime() {
    if (!active) {
        let storage;
        try { storage = window.localStorage; } catch { /* Private/restricted storage: in-memory appearance still works. */ }
        active = createThemeRuntime({ win: window, doc: document, storage });
    }
    return active;
}
const defaultPalette = buildTheme(DEFAULT_APPEARANCE);
export function getVisualTheme() { return active?.getPalette() || defaultPalette; }
