import test from 'node:test';
import assert from 'node:assert/strict';
import { APPEARANCE_KEY, APPEARANCE_BOOT_KEY, DEFAULT_APPEARANCE, DEFAULT_FONT_STACKS, normalizeHex, normalizeFontFamily, normalizeFontSource, buildFontStack, normalizeAppearance, parseAppearance, buildTheme, contrast } from './theme.js';
import { createThemeRuntime } from './themeRuntime.js';
import { seedFromPixels, extractCoverColor } from './monet.js';

test('strict theme imports whitelist fields and reject unsafe/partial/versioned input', () => {
    assert.equal(normalizeHex('#AbC'), '#aabbcc');
    assert.equal(normalizeHex('red;url(x)'), null);
    const valid = parseAppearance(JSON.stringify({ ...DEFAULT_APPEARANCE, account: 'not exported', accent: '#123' }));
    assert.equal(valid.accent, '#112233'); assert.equal(valid.account, undefined);
    for (const raw of ['[]', 'null', '{', JSON.stringify({ version: 2 }), JSON.stringify({ ...DEFAULT_APPEARANCE, light: {} }), ' '.repeat(17000)]) {
        assert.throws(() => parseAppearance(raw));
    }
    assert.deepEqual(normalizeAppearance({ accent: 'bad', mode: 'bad' }), DEFAULT_APPEARANCE);
});

test('legacy themes adopt the glass default and imports reject invalid visibility', () => {
    const legacy = { ...DEFAULT_APPEARANCE };
    delete legacy.glassTransparency;
    const read = glassTransparency => parseAppearance(JSON.stringify({ ...legacy, glassTransparency })).glassTransparency;
    assert.equal(read(), 20);
    for (const value of [0, 60]) assert.equal(read(value), value);
    for (const value of [-1, 61, '50', null, 12.5]) assert.throws(() => read(value));
});

test('all manual extremes and Monet palettes keep text and button contrast >= 4.5', () => {
    for (const mode of ['light', 'dark']) {
        for (const source of ['manual', 'monet']) {
            for (const accent of ['#000000', '#ffffff', '#ffff00', '#00ffff', '#ff00ff', '#2563eb', '#f97316']) {
                for (const background of ['#000000', '#ffffff', '#ff0000', '#005500']) {
                    const p = buildTheme({ ...DEFAULT_APPEARANCE, source, accent, [mode]: { background, surface: accent } }, mode);
                    const t = p.tokens;
                    for (const color of ['medical-500', 'medical-600', 'medical-800', 'medical-900', 'accent-text', 'danger', 'warn', 'success']) {
                        for (const bg of ['medical-50', 'surface-1']) assert.ok(contrast(t[color], t[bg]) >= 4.5,
                            `${mode}/${source}/${accent}/${background} ${color} on ${bg}: ${contrast(t[color], t[bg])}`);
                    }
                    assert.ok(contrast(t['accent-fg'], t.accent) >= 4.5);
                    assert.ok(contrast(t['accent-fg'], t['accent-hover']) >= 4.5);
                    assert.ok(contrast(t['danger-fg'], t.danger) >= 4.5);
                    assert.ok(contrast(t['accent-on-strong'], t['surface-strong']) >= 4.5);
                }
            }
        }
    }
});

function fakeRuntime(initial = {}, restricted = false) {
    const storageMap = new Map(Object.entries(initial));
    const storage = { getItem: k => storageMap.get(k) ?? null, setItem: (k, v) => { if (restricted) throw Error('blocked'); storageMap.set(k, v); }, removeItem: k => storageMap.delete(k) };
    const media = new EventTarget(); media.matches = false;
    const win = new EventTarget(); win.matchMedia = () => media;
    win.CustomEvent = class extends Event { constructor(type, args) { super(type); this.detail = args.detail; } };
    const css = new Map(), classes = new Set();
    const root = { dataset: {}, classList: { toggle(k, on) { if (on) classes.add(k); else classes.delete(k); }, add(k) { classes.add(k); }, remove(k) { classes.delete(k); }, has: k => classes.has(k) }, style: { setProperty: (k, v) => css.set(k, v), getPropertyValue: k => css.get(k) ?? '', getPropertyPriority: k => (css.has(k) ? 'important' : ''), removeProperty: k => css.delete(k) } };
    const runtime = createThemeRuntime({ win, storage, doc: { documentElement: root, querySelectorAll: () => [] } });
    return { runtime, media, win, root, css, storageMap };
}
test('runtime migrates legacy mode, previews without persisting and cancels atomically', () => {
    const f = fakeRuntime({ mp_theme: 'dark' });
    assert.equal(f.runtime.getSnapshot().palette.mode, 'dark');
    f.runtime.preview({ ...DEFAULT_APPEARANCE, accent: '#2563eb', mode: 'light' });
    assert.equal(f.css.get('--accent'), '37 99 235'); assert.equal(f.storageMap.has(APPEARANCE_KEY), false);
    f.runtime.cancel(); assert.equal(f.root.dataset.theme, 'dark'); assert.equal(f.css.get('--accent'), '249 115 22');
    f.runtime.save({ ...DEFAULT_APPEARANCE, accent: '#123456' });
    assert.equal(JSON.parse(f.storageMap.get(APPEARANCE_KEY)).accent, '#123456'); assert.equal(f.storageMap.has('mp_theme'), false);
    const boot = JSON.parse(f.storageMap.get(APPEARANCE_BOOT_KEY));
    assert.equal(boot.preference, f.storageMap.get(APPEARANCE_KEY));
    assert.deepEqual(boot.light.accent, [18, 52, 86]); assert.deepEqual(boot.dark.accent, [18, 52, 86]);
    f.runtime.dispose();
});
test('system mode follows live OS changes, manual mode does not', () => {
    const f = fakeRuntime();
    f.media.matches = true; f.media.dispatchEvent(new Event('change'));
    assert.equal(f.root.dataset.theme, 'dark');
    f.runtime.save({ ...DEFAULT_APPEARANCE, mode: 'light' });
    f.media.dispatchEvent(new Event('change')); assert.equal(f.root.dataset.theme, 'light');
    f.runtime.dispose(); f.media.matches = false; f.media.dispatchEvent(new Event('change'));
    assert.equal(f.root.dataset.theme, 'light');
});
test('corrupt storage and unavailable writes retain a usable appearance with a warning', () => {
    const f = fakeRuntime({ [APPEARANCE_KEY]: '{broken' }, true);
    assert.equal(f.runtime.getSnapshot().appearance.accent, DEFAULT_APPEARANCE.accent);
    assert.equal(f.runtime.save({ ...DEFAULT_APPEARANCE, accent: '#00ff00' }), false);
    assert.equal(f.runtime.getSnapshot().appearance.accent, '#00ff00'); assert.ok(f.runtime.getSnapshot().persistenceError);
    f.runtime.cancel(); assert.equal(f.runtime.getSnapshot().appearance.accent, DEFAULT_APPEARANCE.accent);
    f.runtime.dispose();
});
test('cross-tab theme updates replace stale drafts; clear-storage restores defaults', () => {
    const f = fakeRuntime();
    const dispatch = key => { const e = new Event('storage'); Object.defineProperty(e, 'key', { value: key }); f.win.dispatchEvent(e); };
    f.storageMap.set(APPEARANCE_KEY, JSON.stringify({ ...DEFAULT_APPEARANCE, accent: '#ff00ff' }));
    dispatch(APPEARANCE_KEY); assert.equal(f.runtime.getSnapshot().committed.accent, '#ff00ff');
    f.storageMap.clear(); dispatch(null); assert.equal(f.runtime.getSnapshot().committed.accent, DEFAULT_APPEARANCE.accent);
    f.runtime.dispose();
});
test('Monet HCT derives tonal colors and falls back to the chosen manual seed', () => {
    const f = fakeRuntime();
    f.runtime.preview({ ...DEFAULT_APPEARANCE, source: 'monet', accent: '#ff0000' });
    const fallback = f.css.get('--accent');
    f.runtime.setMonetAccent('#0000ff'); assert.notEqual(f.css.get('--accent'), fallback);
    f.runtime.setMonetAccent(null); assert.equal(f.css.get('--accent'), fallback);
    f.runtime.cancel(); assert.equal(f.css.get('--accent'), '249 115 22'); f.runtime.dispose();
});
test('Monet pixel sampling ignores transparency and selects a real dominant color', () => {
    const pixels = new Uint8ClampedArray(400);
    for (let i = 0; i < 400; i += 4) pixels.set([30, 140, 210, 255], i);
    assert.ok(seedFromPixels(pixels)); assert.equal(seedFromPixels(new Uint8ClampedArray(400)), null);
});
test('cover CORS, abort, missing image and timeout failures never reject', async () => {
    class BrokenImage { set src(_) { queueMicrotask(() => this.onerror?.()); } }
    assert.equal(await extractCoverColor('x', { ImageCtor: BrokenImage, documentRef: { createElement() {} } }), null);
    assert.equal(await extractCoverColor(null), null);
    const abort = new AbortController();
    class HangingImage { set src(_) {} }
    const options = { ImageCtor: HangingImage, documentRef: { createElement() {} }, timeoutMs: 5 };
    const pending = extractCoverColor('x', { ...options, signal: abort.signal }); abort.abort();
    assert.equal(await pending, null); assert.equal(await extractCoverColor('x', options), null);
    class LoadedImage { set src(_) { queueMicrotask(() => this.onload?.()); } }
    assert.equal(await extractCoverColor('cross-origin', { ImageCtor: LoadedImage, documentRef: {
        createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData() { throw new Error('tainted canvas'); } }) })
    } }), null);
});
test('setMonetAccent is idempotent and does not dispatch redundant events', () => {
    const f = fakeRuntime();
    f.runtime.preview({ ...DEFAULT_APPEARANCE, source: 'monet', accent: '#ff0000' });
    let events = 0;
    f.win.addEventListener('music-party:theme-change', () => events++);
    f.runtime.setMonetAccent('#0000ff');
    assert.equal(events, 1);
    f.runtime.setMonetAccent('#0000ff');
    assert.equal(events, 1, 'identical accent must not re-dispatch or recalculate');
    f.runtime.setMonetAccent('#00ff00');
    assert.equal(events, 2);
    f.runtime.dispose();
});

test('custom local fonts sanitize unsafe input, stay backward-compatible, and sync to CSS variables', () => {
    assert.equal(normalizeFontFamily('  LXGW   WenKai '), 'LXGW WenKai');
    assert.equal(normalizeFontFamily('Bad;url(x)'), '');
    assert.throws(() => normalizeFontFamily('Bad;url(x)', { strict: true }));
    assert.throws(() => normalizeFontFamily('inherit', { strict: true }));
    assert.equal(buildFontStack('', 'sans'), DEFAULT_FONT_STACKS.sans);
    assert.ok(buildFontStack('Consolas', 'mono').startsWith('"Consolas", '));
    assert.ok(buildFontStack('system-ui', 'sans').startsWith('system-ui, '));

    // Legacy v1 JSON without fonts field or without lyric field remains strictly valid
    const legacy = { ...DEFAULT_APPEARANCE };
    delete legacy.fonts;
    const parsedLegacy = parseAppearance(JSON.stringify(legacy));
    assert.deepEqual(parsedLegacy.fonts, { sans: '', mono: '', lyric: '' });
    const legacyTwoSlots = parseAppearance(JSON.stringify({ ...DEFAULT_APPEARANCE, fonts: { sans: 'PingFang SC', mono: 'Consolas' } }));
    assert.deepEqual(legacyTwoSlots.fonts, { sans: 'PingFang SC', mono: 'Consolas', lyric: '' });

    const f = fakeRuntime();
    f.runtime.preview({ ...DEFAULT_APPEARANCE, fonts: { sans: 'PingFang SC', mono: 'Consolas', lyric: 'LXGW WenKai' } });
    assert.ok(f.css.get('--font-sans').startsWith('"PingFang SC", '));
    assert.ok(f.css.get('--font-mono').startsWith('"Consolas", '));
    assert.ok(f.css.get('--font-lyric').startsWith('"LXGW WenKai", '));
    f.runtime.cancel();
    assert.equal(f.css.get('--font-sans'), DEFAULT_FONT_STACKS.sans);
    assert.equal(f.css.get('--font-lyric'), DEFAULT_FONT_STACKS.lyric);
    f.runtime.save({ ...DEFAULT_APPEARANCE, fonts: { sans: 'MiSans', mono: 'Fira Code', lyric: 'Noto Serif SC' } });
    const boot = JSON.parse(f.storageMap.get(APPEARANCE_BOOT_KEY));
    assert.ok(boot.fonts.sans.startsWith('"MiSans", '));
    assert.ok(boot.fonts.mono.startsWith('"Fira Code", '));
    assert.ok(boot.fonts.lyric.startsWith('"Noto Serif SC", '));
    f.runtime.dispose();
});

test('font sources validate provider whitelists, canonicalize zeoseven URLs, and drive font stacks', () => {
    const loli = normalizeFontSource({
        provider: 'loli',
        family: 'Noto Serif SC',
        url: 'https://fonts.loli.net/css2?family=Noto+Serif+SC:wght@400;700&display=swap'
    }, { strict: true });
    assert.equal(loli.provider, 'loli');
    assert.equal(loli.format, 'css');

    // Reject untrusted remote URL in strict mode
    assert.throws(() => normalizeFontSource({
        provider: 'loli',
        family: 'Evil',
        url: 'https://evil.example/font.css'
    }, { strict: true }));
    assert.equal(normalizeFontSource({
        provider: 'loli',
        family: 'Evil',
        url: 'https://evil.example/font.css'
    }), null);

    // ZeoSeven always reconstructs canonical URL and rejects traversal ids
    const zsftCss = normalizeFontSource({
        provider: 'zeoseven',
        id: '309',
        family: 'KingHwaOldSong',
        displayName: '京华老宋体',
        format: 'css',
        url: 'https://evil.example/ignored.css'
    }, { strict: true });
    assert.equal(zsftCss.url, 'https://fontsapi.zeoseven.com/309/main/result.css');
    assert.equal(zsftCss.family, 'KingHwaOldSong');

    const zsftWoff2 = normalizeFontSource({
        provider: 'zeoseven',
        id: '1001',
        displayName: '秋浮繁星体',
        format: 'woff2'
    }, { strict: true });
    assert.equal(zsftWoff2.url, 'https://fontsapi.zeoseven.com/1001/main.woff2');
    assert.equal(zsftWoff2.family, 'mp-zsft-1001');

    assert.throws(() => normalizeFontSource({ provider: 'zeoseven', id: '../bad', format: 'css' }, { strict: true }));

    // Upload source
    const upload = normalizeFontSource({
        provider: 'upload',
        id: 'uf_abc123',
        family: 'mp-upload-uf_abc123',
        displayName: 'MyFont'
    }, { strict: true });
    assert.equal(upload.format, 'upload');
    assert.equal(upload.url, undefined);

    // buildTheme uses resolved CSS family from fontSources when present
    const theme = buildTheme({
        ...DEFAULT_APPEARANCE,
        fonts: {
            sans: '京华老宋体',
            mono: '秋浮繁星体',
            lyric: 'Noto Serif SC',
            sources: { sans: zsftCss, mono: zsftWoff2, lyric: loli }
        }
    });
    assert.ok(theme.fonts.sans.startsWith('"KingHwaOldSong", '));
    assert.ok(theme.fonts.mono.startsWith('"mp-zsft-1001", '));
    assert.ok(theme.fonts.lyric.startsWith('"Noto Serif SC", '));
});

test('appearance defaults to standard, drives a class, and rejects unknown ids strictly', () => {
    const f = fakeRuntime({});
    assert.equal(f.runtime.getSnapshot().appearance.appearance, 'standard');
    assert.equal(f.root.classList.has('appearance-cinder-wall'), false);
    f.runtime.save({ ...f.runtime.getSnapshot().appearance, appearance: 'cinder-wall' });
    assert.equal(f.runtime.getSnapshot().appearance.appearance, 'cinder-wall');
    assert.equal(f.root.classList.has('appearance-cinder-wall'), true);
    f.runtime.save({ ...f.runtime.getSnapshot().appearance, appearance: 'standard' });
    assert.equal(f.runtime.getSnapshot().appearance.appearance, 'standard');
    assert.equal(f.root.classList.has('appearance-cinder-wall'), false);
    assert.throws(() => normalizeAppearance({ version: 1, mode: 'system', source: 'manual', appearance: 'nope' }, { strict: true }), /外观无效/);
    assert.equal(normalizeAppearance({ appearance: 'nope' }).appearance, 'standard');
});
