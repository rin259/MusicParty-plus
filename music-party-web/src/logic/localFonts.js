import { isGenericFontFamily, normalizeFontFamily } from './theme.js';

export const DEFAULT_PAGE_WEBFONTS = ['noto sans sc', 'jetbrains mono'];

export function supportsLocalFontAccess(win = globalThis.window) {
    return typeof win?.queryLocalFonts === 'function';
}

export async function queryInstalledFontFamilies(win = globalThis.window) {
    if (!supportsLocalFontAccess(win)) {
        return {
            families: [],
            error: '当前浏览器不支持自动读取本机字体列表，可直接输入字体名（自动匹配本机与在线字体）或导入字体文件。'
        };
    }
    try {
        const list = await win.queryLocalFonts();
        const unique = new Set();
        for (const entry of list || []) {
            const name = normalizeFontFamily(entry?.family);
            if (name) unique.add(name);
        }
        const families = [...unique].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { sensitivity: 'base' }));
        return {
            families,
            error: families.length ? '' : '未读取到可用本机字体，可直接输入字体名或导入字体文件。'
        };
    } catch (err) {
        const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
        return {
            families: [],
            error: denied
                ? '未授予本机字体访问权限，可稍后重试、直接输入字体名或导入字体文件。'
                : '读取本机字体失败，可直接输入字体名或导入字体文件。'
        };
    }
}

export function isFontInInstalledList(family, installedFonts = []) {
    const normalized = normalizeFontFamily(family).toLowerCase();
    if (!normalized || !Array.isArray(installedFonts) || !installedFonts.length) return false;
    return installedFonts.some(item => normalizeFontFamily(item).toLowerCase() === normalized);
}

function isLoadedAsDocumentFont(lowerFamily, doc) {
    const fonts = doc?.fonts;
    if (!fonts || typeof fonts[Symbol.iterator] !== 'function') return false;
    try {
        for (const face of fonts) {
            if (face?.status && face.status !== 'loaded') continue;
            const cleaned = String(face?.family || '').trim().replace(/^["']|["']$/g, '').toLowerCase();
            if (cleaned === lowerFamily) return true;
        }
    } catch { /* ignore */ }
    return false;
}

function renderPixelBytes(ctx, fontSpec, text, w, h) {
    ctx.clearRect(0, 0, w, h);
    ctx.font = fontSpec;
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#000';
    ctx.fillText(text, 2, 4);
    return ctx.getImageData(0, 0, w, h).data;
}

function pixelsDiffer(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return true;
    }
    return false;
}

/**
 * 检测字体是否在当前设备本地可用（无需 queryLocalFonts 权限也可在桌面/移动端运行）。
 * 优先使用已读取的本机列表；否则用离屏 canvas 像素/宽度对比检测，并排除页面已注入的 WebFont。
 */
export function detectLocalFont(family, {
    installedFonts = [],
    ignoreFamilies = DEFAULT_PAGE_WEBFONTS,
    doc = globalThis.document
} = {}) {
    const normalized = normalizeFontFamily(family);
    if (!normalized) return false;
    if (isGenericFontFamily(normalized)) return true;
    if (isFontInInstalledList(normalized, installedFonts)) return true;

    const lower = normalized.toLowerCase();
    const ignored = new Set((ignoreFamilies || []).map(x => String(x || '').trim().toLowerCase()).filter(Boolean));
    if (ignored.has(lower) || isLoadedAsDocumentFont(lower, doc)) {
        return false;
    }

    if (!doc || typeof doc.createElement !== 'function') return false;
    let canvas, ctx;
    try {
        canvas = doc.createElement('canvas');
        ctx = canvas?.getContext?.('2d', { willReadFrequently: true }) || canvas?.getContext?.('2d');
    } catch {
        return false;
    }
    if (!ctx || typeof ctx.measureText !== 'function') return false;

    const baselines = ['monospace', 'sans-serif', 'serif'];
    const quoted = `"${normalized}"`;

    // 优先做像素比对（中文字体大多等宽 1em，仅测宽度会漏判）；先自检防止浏览器抗指纹随机噪点误判
    if (typeof ctx.fillText === 'function' && typeof ctx.getImageData === 'function') {
        try {
            const w = 80, h = 32;
            canvas.width = w;
            canvas.height = h;
            const probe = '永gW0';
            const check1 = renderPixelBytes(ctx, '22px serif', probe, w, h);
            const check2 = renderPixelBytes(ctx, '22px serif', probe, w, h);
            if (!pixelsDiffer(check1, check2)) {
                for (const base of baselines) {
                    const baseBytes = renderPixelBytes(ctx, `22px ${base}`, probe, w, h);
                    const testBytes = renderPixelBytes(ctx, `22px ${quoted}, ${base}`, probe, w, h);
                    if (pixelsDiffer(baseBytes, testBytes)) return true;
                }
                return false;
            }
        } catch { /* fallback to width comparison */ }
    }

    const widthProbe = 'mmmmmmmmmmlliWW0123456789永国测字';
    for (const base of baselines) {
        ctx.font = `72px ${base}`;
        const baseWidth = ctx.measureText(widthProbe).width;
        ctx.font = `72px ${quoted}, ${base}`;
        const testWidth = ctx.measureText(widthProbe).width;
        if (Math.abs(testWidth - baseWidth) > 0.1) return true;
    }
    return false;
}
