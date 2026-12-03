import { normalizeFontFamily } from './theme.js';

export function supportsLocalFontAccess(win = globalThis.window) {
    return typeof win?.queryLocalFonts === 'function';
}

export async function queryInstalledFontFamilies(win = globalThis.window) {
    if (!supportsLocalFontAccess(win)) {
        return {
            families: [],
            error: '当前浏览器不支持自动读取本机字体列表，可直接选择推荐项或手动输入字体名称。'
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
            error: families.length ? '' : '未读取到可用本机字体，可手动输入已安装的字体名称。'
        };
    } catch (err) {
        const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
        return {
            families: [],
            error: denied
                ? '未授予本机字体访问权限，可稍后重试或直接手动输入字体名称。'
                : '读取本机字体失败，可直接手动输入已安装的字体名称。'
        };
    }
}
