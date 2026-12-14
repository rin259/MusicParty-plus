import { CorePalette, argbFromHex, hexFromArgb } from '@material/material-color-utilities';

export const APPEARANCE_KEY = 'mp_appearance_v1';
export const APPEARANCE_BOOT_KEY = 'mp_appearance_boot_v1';
export const FONT_SLOTS = ['sans', 'mono', 'lyric'];
export const DEFAULT_FONT_STACKS = {
    sans: '"Noto Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "微软雅黑", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace, "PingFang SC", "Microsoft YaHei"',
    lyric: '"Noto Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "微软雅黑", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
};
const GENERIC_FONT_FAMILIES = new Set([
    'sans-serif', 'serif', 'monospace', 'system-ui', 'ui-sans-serif',
    'ui-serif', 'ui-monospace', 'cursive', 'fantasy'
]);
const CSS_WIDE_KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);
const SAFE_FONT_FAMILY_RE = /^[\p{L}\p{N}\s._+-]+$/u;
const SAFE_LOLI_URL_RE = /^https:\/\/fonts\.loli\.net\/css2\?[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+$/;
const SAFE_ZEOSEVEN_ID_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const SAFE_UPLOAD_ID_RE = /^uf_[a-zA-Z0-9_-]{1,64}$/;
const SAFE_UPLOAD_FAMILY_RE = /^mp-upload-[a-zA-Z0-9_-]{1,64}$/;

export function isGenericFontFamily(value) {
    if (typeof value !== 'string') return false;
    return GENERIC_FONT_FAMILIES.has(value.trim().toLowerCase());
}

export function normalizeFontSource(raw, { strict = false } = {}) {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== 'object' || Array.isArray(raw)) {
        if (strict) throw new Error('字体来源配置无效');
        return null;
    }
    const provider = typeof raw.provider === 'string' ? raw.provider.trim().toLowerCase() : '';
    if (provider === 'loli') {
        const family = normalizeFontFamily(raw.family, { strict });
        const url = typeof raw.url === 'string' ? raw.url.trim() : '';
        if (!family || url.length > 300 || !SAFE_LOLI_URL_RE.test(url)) {
            if (strict) throw new Error('fonts.loli.net 字体来源配置无效');
            return null;
        }
        const displayName = normalizeFontFamily(raw.displayName) || family;
        return { provider: 'loli', family, displayName, format: 'css', url };
    }
    if (provider === 'zeoseven') {
        const id = typeof raw.id === 'string' ? raw.id.trim() : '';
        const format = raw.format === 'woff2' ? 'woff2' : (raw.format === 'css' ? 'css' : '');
        if (!SAFE_ZEOSEVEN_ID_RE.test(id) || !format) {
            if (strict) throw new Error('ZeoSeven 字体来源配置无效');
            return null;
        }
        const url = format === 'woff2'
            ? `https://fontsapi.zeoseven.com/${id}/main.woff2`
            : `https://fontsapi.zeoseven.com/${id}/main/result.css`;
        const displayName = normalizeFontFamily(raw.displayName) || normalizeFontFamily(raw.family) || id;
        const family = format === 'woff2'
            ? `mp-zsft-${id}`
            : (normalizeFontFamily(raw.family) || displayName);
        return { provider: 'zeoseven', id, family, displayName, format, url };
    }
    if (provider === 'upload') {
        const id = typeof raw.id === 'string' ? raw.id.trim() : '';
        const family = typeof raw.family === 'string' ? raw.family.trim() : '';
        if (!SAFE_UPLOAD_ID_RE.test(id) || !SAFE_UPLOAD_FAMILY_RE.test(family)) {
            if (strict) throw new Error('导入字体来源配置无效');
            return null;
        }
        const displayName = normalizeFontFamily(raw.displayName) || 'Custom Font';
        return { provider: 'upload', id, family, displayName, format: 'upload' };
    }
    if (strict) throw new Error('不支持的字体来源类型');
    return null;
}

export function normalizeFontFamily(value, { strict = false } = {}) {
    if (value === undefined || value === null || value === '') return '';
    if (typeof value !== 'string') {
        if (strict) throw new Error('字体名称必须是字符串');
        return '';
    }
    const cleaned = value.trim().replace(/\s+/g, ' ');
    if (!cleaned) return '';
    if (cleaned.length > 80 || CSS_WIDE_KEYWORDS.has(cleaned.toLowerCase()) || !SAFE_FONT_FAMILY_RE.test(cleaned)) {
        if (strict) throw new Error('字体名称包含不支持的字符或过长');
        return '';
    }
    return cleaned;
}

export function buildFontStack(family, kind = 'sans') {
    const fallback = DEFAULT_FONT_STACKS[kind] || DEFAULT_FONT_STACKS.sans;
    const normalized = normalizeFontFamily(family);
    if (!normalized) return fallback;
    const lead = GENERIC_FONT_FAMILIES.has(normalized.toLowerCase())
        ? normalized.toLowerCase()
        : `"${normalized}"`;
    return `${lead}, ${fallback}`;
}

// 外观（版式与圆角）与配色正交：配色仍由用户的自定义色/壁纸决定。
export const APPEARANCES = {
    standard: { label: '标准' },
    'cinder-wall': {
        label: 'Cinder Wall',
        // 中性阶必须由 JS 注入的 inline important 才压得住 runtime 自己写的 inline，
        // 所以这些值必须留在这里，不能只写进 CSS。
        light: {
            // 浅色态是灰墙，不是白纸：页面与 raised 分别压到 6%/4%，
            // 面板才浮得起来（白纸上一片白卡片等于没有层次）。
            'medical-50': '239 239 239', 'medical-100': '244 244 245', 'medical-200': '226 226 228',
            'medical-300': '200 201 205', 'medical-400': '142 143 148', 'medical-500': '94 95 99',
            'medical-600': '72 73 77', 'medical-700': '52 53 57', 'medical-800': '30 31 34',
            'medical-900': '17 18 20', 'surface-1': '255 255 255', 'surface-2': '250 250 251',
            'surface-strong': '17 18 20'
        },
        dark: {
            'medical-50': '11 12 14', 'medical-100': '23 24 27', 'medical-200': '35 36 40',
            'medical-300': '58 59 65', 'medical-400': '118 118 114', 'medical-500': '166 166 162',
            'medical-600': '190 190 186', 'medical-700': '214 213 209', 'medical-800': '235 234 230',
            'medical-900': '245 243 239', 'surface-1': '23 24 27', 'surface-2': '35 36 40',
            'surface-strong': '245 243 239', 'ink': '245 243 239', 'ink-fg': '11 12 14'
        },
        accent: {
            'accent': '245 91 35', 'accent-hover': '251 141 46',
            'accent-text': { light: '194 65 12', dark: '251 141 46' },
            'accent-fg': '26 11 3', 'accent-glow': '251 141 46'
        }
    }
};
export const APPEARANCE_IDS = Object.keys(APPEARANCES);
export const DEFAULT_APPEARANCE = {
    glassTransparency: 20,
    version: 1, mode: 'system', source: 'manual', appearance: 'standard', accent: '#f97316',
    light: { background: '#f9fafb', surface: '#ffffff' },
    dark: { background: '#0e1116', surface: '#161a22' },
    fonts: { sans: '', mono: '', lyric: '' }
};
export const THEME_PRESETS = [
    { name: '标志橙', color: '#f97316' }, { name: '海洋蓝', color: '#2563eb' },
    { name: '森林绿', color: '#059669' }, { name: '鸢尾紫', color: '#8b5cf6' },
    { name: '玫瑰红', color: '#e11d48' }, { name: '湖水青', color: '#0891b2' },
    { name: '琥珀金', color: '#eab308' }, { name: '石墨灰', color: '#64748b' }
];
export function normalizeHex(value) {
    if (typeof value !== 'string') return null;
    const hex = value.trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(hex)) return hex;
    if (/^#[0-9a-f]{3}$/.test(hex)) return `#${[...hex.slice(1)].map(c => c + c).join('')}`;
    return null;
}
export const hexRgb = hex => normalizeHex(hex)?.slice(1).match(/../g).map(c => parseInt(c, 16));
export const rgbHex = rgb => `#${rgb.map(c => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('')}`;
export const mixRgb = (a, b, t) => a.map((c, i) => Math.round(c + (b[i] - c) * t));
export const luminance = rgb => rgb.map(c => c / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
export function readableColor(seed, backgrounds, minimum = 4.5) {
    const black = [0, 0, 0], white = [255, 255, 255];
    const score = c => Math.min(...backgrounds.map(bg => contrast(c, bg)));
    if (score(seed) >= minimum) return seed;
    const target = score(black) >= score(white) ? black : white;
    for (let i = 1; i <= 100; i++) {
        const next = mixRgb(seed, target, i / 100);
        if (score(next) >= minimum) return next;
    }
    return target;
}
// Keep both modes readable even when an imported surface has the opposite brightness.
function safeSurface(hex, dark) {
    const rgb = hexRgb(hex), target = dark ? [0, 0, 0] : [255, 255, 255];
    for (let i = 0; i <= 100; i++) {
        const c = mixRgb(rgb, target, i / 100), l = luminance(c);
        if (dark ? l <= 0.045 : l >= 0.6) return c;
    }
    return target;
}
export function normalizeAppearance(raw = {}, { strict = false } = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('主题文件必须是 JSON 对象');
    if (strict && raw.version !== 1) throw new Error('不支持的主题文件版本');
    const mode = ['system', 'light', 'dark'].includes(raw.mode) ? raw.mode : DEFAULT_APPEARANCE.mode;
    if (strict && mode !== raw.mode) throw new Error('主题模式无效');
    const source = ['manual', 'monet'].includes(raw.source) ? raw.source : 'manual';
    if (strict && source !== raw.source) throw new Error('主题取色方式无效');
    const appearance = APPEARANCE_IDS.includes(raw.appearance) ? raw.appearance : 'standard';
    if (strict && appearance !== (raw.appearance ?? 'standard')) throw new Error('外观无效');
    const color = (value, fallback) => {
        const parsed = normalizeHex(value);
        if (strict && !parsed) throw new Error('颜色须为 #RGB 或 #RRGGBB 格式');
        return parsed || fallback;
    };
    const result = { version: 1, mode, source, appearance, accent: color(raw.accent, DEFAULT_APPEARANCE.accent) };
    const transparency = raw.glassTransparency;
    const valid = Number.isInteger(transparency) && transparency >= 0 && transparency <= 60;
    if (strict && transparency !== undefined && !valid) throw new Error('玻璃透明度须为 0 到 60 的整数');
    result.glassTransparency = valid ? transparency : DEFAULT_APPEARANCE.glassTransparency;
    for (const name of ['light', 'dark']) {
        result[name] = {};
        for (const key of ['background', 'surface']) result[name][key] = color(raw[name]?.[key], DEFAULT_APPEARANCE[name][key]);
    }
    if (raw.fonts === undefined) {
        result.fonts = { sans: '', mono: '', lyric: '' };
    } else if (!raw.fonts || typeof raw.fonts !== 'object' || Array.isArray(raw.fonts)) {
        if (strict) throw new Error('字体配置格式无效');
        result.fonts = { sans: '', mono: '', lyric: '' };
    } else {
        result.fonts = {
            sans: normalizeFontFamily(raw.fonts.sans, { strict }),
            mono: normalizeFontFamily(raw.fonts.mono, { strict }),
            lyric: normalizeFontFamily(raw.fonts.lyric, { strict })
        };
        if (raw.fonts.sources !== undefined && raw.fonts.sources !== null) {
            if (typeof raw.fonts.sources !== 'object' || Array.isArray(raw.fonts.sources)) {
                if (strict) throw new Error('字体来源配置格式无效');
            } else {
                const sources = {};
                for (const slot of FONT_SLOTS) {
                    if (!result.fonts[slot]) continue;
                    const normalizedSource = normalizeFontSource(raw.fonts.sources[slot], { strict });
                    if (normalizedSource) sources[slot] = normalizedSource;
                }
                if (Object.keys(sources).length) {
                    result.fonts.sources = sources;
                }
            }
        }
    }
    return result;
}
export function parseAppearance(text) {
    if (typeof text !== 'string' || text.length > 16_384) throw new Error('主题文件过大（最多 16 KB）');
    let raw;
    try { raw = JSON.parse(text); } catch { throw new Error('无法读取 JSON 主题文件'); }
    return normalizeAppearance(raw, { strict: true });
}
export function buildTheme(appearance, resolvedMode = 'light', accentOverride = null) {
    const prefs = normalizeAppearance(appearance), dark = resolvedMode === 'dark';
    const mode = dark ? 'dark' : 'light';
    let background = safeSurface(prefs[mode].background, dark), surface = safeSurface(prefs[mode].surface, dark);
    const fg = dark ? [248, 250, 252] : [17, 24, 39];
    let accent = hexRgb(prefs.accent);
    // Monet uses Google's HCT tonal palettes, not an RGB average masquerading as Material You.
    // Preserve the user's surfaces, adding restrained neutral hue rather than replacing brightness.
    if (prefs.source === 'monet') {
        const palette = CorePalette.of(argbFromHex(accentOverride || prefs.accent));
        const tone = (p, t) => hexRgb(hexFromArgb(p.tone(t)));
        accent = tone(palette.a1, dark ? 80 : 40);
        background = mixRgb(background, tone(palette.n1, dark ? 6 : 98), 0.25);
        surface = mixRgb(surface, tone(palette.n2, dark ? 10 : 99), 0.25);
    }
    const accentFg = readableColor([24, 18, 12], [accent]);
    let hover = mixRgb(accent, luminance(accentFg) > 0.5 ? [0, 0, 0] : [255, 255, 255], 0.1);
    if (contrast(accentFg, hover) < 4.5) hover = accent;
    const backgrounds = [background, surface, mixRgb(background, accent, 0.1)];
    const tokens = {
        'medical-50': background, 'medical-100': mixRgb(background, fg, dark ? 0.035 : 0.025),
        'medical-200': mixRgb(background, fg, dark ? 0.13 : 0.1),
        'medical-300': mixRgb(background, fg, dark ? 0.23 : 0.2),
        'medical-400': mixRgb(background, fg, 0.48),
        'medical-500': readableColor(mixRgb(background, fg, 0.57), backgrounds),
        'medical-600': readableColor(mixRgb(background, fg, 0.7), backgrounds),
        'medical-700': mixRgb(background, fg, 0.83), 'medical-800': mixRgb(background, fg, 0.93), 'medical-900': fg,
        'surface-1': surface, 'surface-2': mixRgb(surface, fg, dark ? 0.025 : 0.04),
        'surface-strong': dark ? [51, 65, 85] : [17, 24, 39],
        'accent-on-strong': readableColor(accent, [dark ? [51, 65, 85] : [17, 24, 39]]),
        'accent': accent, 'accent-hover': hover, 'accent-fg': accentFg,
        'accent-text': readableColor(accent, backgrounds), 'accent-glow': mixRgb(accent, [255, 255, 255], 0.4),
        'ink': fg, 'ink-fg': background, 'scrim': [10, 14, 20]
    };
    for (const [name, seed] of Object.entries({ danger: [185, 28, 28], success: [21, 128, 61], warn: [133, 77, 14] })) {
        const tint = mixRgb(surface, seed, dark ? 0.2 : 0.07);
        tokens[name] = readableColor(seed, [...backgrounds, tint]);
        tokens[`${name}-bg`] = tint;
        tokens[`${name}-border`] = mixRgb(surface, tokens[name], 0.4);
        tokens[`${name}-fg`] = readableColor([255, 255, 255], [tokens[name]]);
    }
    const fontSources = prefs.fonts.sources || {};
    const fonts = {
        sans: buildFontStack(fontSources.sans?.family || prefs.fonts.sans, 'sans'),
        mono: buildFontStack(fontSources.mono?.family || prefs.fonts.mono, 'mono'),
        lyric: buildFontStack(fontSources.lyric?.family || prefs.fonts.lyric, 'lyric')
    };
    return { mode, tokens, fonts, fontSources, background: rgbHex(background), accent, hover, glow: tokens['accent-glow'] };
}
