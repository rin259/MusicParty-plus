import { luminance, rgbHex } from './theme.js';

export const LIGHT_LUMINANCE_THRESHOLD = 0.1791;

function clampByte(value) {
    return Math.max(0, Math.min(255, Math.round(Number(value) || 0)));
}

function clampAlpha(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 1;
    return Math.max(0, Math.min(1, n));
}

export function parseCssColor(value) {
    if (typeof value !== 'string') return null;
    const raw = value.trim();
    if (!raw || raw === 'transparent') return null;

    if (raw.startsWith('#')) {
        const hex = raw.slice(1);
        if (/^[0-9a-f]{3}$/i.test(hex)) {
            return {
                r: parseInt(hex[0] + hex[0], 16),
                g: parseInt(hex[1] + hex[1], 16),
                b: parseInt(hex[2] + hex[2], 16),
                a: 1
            };
        }
        if (/^[0-9a-f]{6}$/i.test(hex)) {
            return {
                r: parseInt(hex.slice(0, 2), 16),
                g: parseInt(hex.slice(2, 4), 16),
                b: parseInt(hex.slice(4, 6), 16),
                a: 1
            };
        }
        if (/^[0-9a-f]{8}$/i.test(hex)) {
            return {
                r: parseInt(hex.slice(0, 2), 16),
                g: parseInt(hex.slice(2, 4), 16),
                b: parseInt(hex.slice(4, 6), 16),
                a: clampAlpha(parseInt(hex.slice(6, 8), 16) / 255)
            };
        }
        return null;
    }

    const rgbMatch = raw.match(/^rgba?\((.+)\)$/i);
    if (rgbMatch) {
        const parts = rgbMatch[1].trim().split(/[\s,/]+/).filter(Boolean);
        if (parts.length < 3) return null;
        const r = Number(parts[0]);
        const g = Number(parts[1]);
        const b = Number(parts[2]);
        if (![r, g, b].every(Number.isFinite)) return null;
        let a = 1;
        if (parts[3] !== undefined) {
            const rawAlpha = parts[3].endsWith('%') ? Number(parts[3].slice(0, -1)) / 100 : Number(parts[3]);
            if (!Number.isFinite(rawAlpha)) return null;
            a = clampAlpha(rawAlpha);
        }
        return { r: clampByte(r), g: clampByte(g), b: clampByte(b), a };
    }

    const tripletMatch = raw.match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s*\/\s*([0-9.]+%?))?$/);
    if (tripletMatch) {
        let a = 1;
        if (tripletMatch[4] !== undefined) {
            const rawAlpha = tripletMatch[4].endsWith('%')
                ? Number(tripletMatch[4].slice(0, -1)) / 100
                : Number(tripletMatch[4]);
            if (!Number.isFinite(rawAlpha)) return null;
            a = clampAlpha(rawAlpha);
        }
        return {
            r: clampByte(tripletMatch[1]),
            g: clampByte(tripletMatch[2]),
            b: clampByte(tripletMatch[3]),
            a
        };
    }

    return null;
}

export function compositeColor(fg, bg) {
    const alpha = clampAlpha(fg?.a ?? 1);
    const inv = 1 - alpha;
    return {
        r: clampByte((fg?.r ?? 0) * alpha + (bg?.r ?? 0) * inv),
        g: clampByte((fg?.g ?? 0) * alpha + (bg?.g ?? 0) * inv),
        b: clampByte((fg?.b ?? 0) * alpha + (bg?.b ?? 0) * inv),
        a: 1
    };
}

export function isLightColor(rgb) {
    if (!rgb) return false;
    return luminance([clampByte(rgb.r), clampByte(rgb.g), clampByte(rgb.b)]) > LIGHT_LUMINANCE_THRESHOLD;
}

function readVarColor(doc, win, name) {
    const root = doc?.documentElement;
    if (!root) return null;
    const inlineVal = root.style?.getPropertyValue?.(name);
    const parsedInline = parseCssColor(inlineVal);
    if (parsedInline) return parsedInline;
    const computedVal = win?.getComputedStyle?.(root)?.getPropertyValue?.(name);
    return parseCssColor(computedVal);
}

function isRootDark(root) {
    if (!root) return false;
    if (root.dataset?.theme === 'dark') return true;
    const cl = root.classList;
    if (typeof cl?.contains === 'function' && cl.contains('dark')) return true;
    if (typeof cl?.has === 'function' && cl.has('dark')) return true;
    return false;
}

export function resolveSystemBarAppearance(doc, win) {
    const root = doc?.documentElement;
    const dark = isRootDark(root);
    const fallback = dark ? { r: 14, g: 17, b: 22, a: 1 } : { r: 249, g: 250, b: 251, a: 1 };

    let base = readVarColor(doc, win, '--medical-50');
    if (!base || base.a <= 0) {
        const bodyBg = doc?.body ? parseCssColor(win?.getComputedStyle?.(doc.body)?.backgroundColor) : null;
        if (bodyBg && bodyBg.a > 0) base = bodyBg;
    }
    if (!base || base.a <= 0) {
        base = fallback;
    } else if (base.a < 1) {
        base = compositeColor(base, fallback);
    }

    let top = base;
    let bottom = base;

    const openDialog = doc?.querySelector?.('dialog[open]');
    if (openDialog) {
        let backdrop = parseCssColor(win?.getComputedStyle?.(openDialog, '::backdrop')?.backgroundColor);
        if (!backdrop || backdrop.a <= 0) {
            const scrim = readVarColor(doc, win, '--scrim') || { r: 10, g: 14, b: 20, a: 1 };
            backdrop = { r: scrim.r, g: scrim.g, b: scrim.b, a: 0.7 };
        }
        top = compositeColor(backdrop, top);
        bottom = compositeColor(backdrop, bottom);
    }

    return {
        bgColor: rgbHex([base.r, base.g, base.b]),
        topColor: rgbHex([top.r, top.g, top.b]),
        bottomColor: rgbHex([bottom.r, bottom.g, bottom.b]),
        lightStatus: isLightColor(top),
        lightNav: isLightColor(bottom)
    };
}

export function syncAndroidSystemBars(
    win = typeof window !== 'undefined' ? window : null,
    doc = typeof document !== 'undefined' ? document : null
) {
    if (!win?.AndroidBridge?.updateSystemBars || !doc) return null;
    const state = resolveSystemBarAppearance(doc, win);
    try {
        win.AndroidBridge.updateSystemBars(JSON.stringify(state));
    } catch {
        // Ignore bridge invocation failures outside an active WebView host.
    }
    return state;
}

export function syncAndroidImmersive(
    active,
    win = typeof window !== 'undefined' ? window : null
) {
    if (!win?.AndroidBridge?.setImmersive) return false;
    try {
        win.AndroidBridge.setImmersive(Boolean(active));
        return true;
    } catch {
        return false;
    }
}

export function isAndroidImmersiveHost(win = typeof window !== 'undefined' ? window : null) {
    return Boolean(typeof win?.AndroidBridge?.setImmersive === 'function');
}

function isDialogMutation(mutation) {
    if (mutation.type === 'attributes') {
        return mutation.target?.nodeName === 'DIALOG' && mutation.attributeName === 'open';
    }
    if (mutation.type === 'childList') {
        for (const node of mutation.addedNodes || []) {
            if (node?.nodeName === 'DIALOG' || node?.querySelector?.('dialog')) return true;
        }
        for (const node of mutation.removedNodes || []) {
            if (node?.nodeName === 'DIALOG' || node?.querySelector?.('dialog')) return true;
        }
    }
    return false;
}

export function installAndroidShellSync({
    win = typeof window !== 'undefined' ? window : null,
    doc = typeof document !== 'undefined' ? document : null
} = {}) {
    if (!win || !doc) return () => {};

    win.__mpAndroidShellManaged = true;
    const sync = () => syncAndroidSystemBars(win, doc);
    win.__mpSyncAndroidShell = sync;

    sync();
    win.addEventListener?.('music-party:theme-change', sync);

    let observer = null;
    if (typeof MutationObserver !== 'undefined' && doc.body) {
        observer = new MutationObserver((mutations) => {
            if (mutations.some(isDialogMutation)) sync();
        });
        observer.observe(doc.body, {
            attributes: true,
            attributeFilter: ['open'],
            childList: true,
            subtree: true
        });
    }

    return () => {
        win.removeEventListener?.('music-party:theme-change', sync);
        observer?.disconnect();
        if (win.__mpSyncAndroidShell === sync) {
            delete win.__mpSyncAndroidShell;
        }
    };
}
