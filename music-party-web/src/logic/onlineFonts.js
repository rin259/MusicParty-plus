import client from '../api/client.js';
import { isGenericFontFamily, normalizeFontFamily } from './theme.js';
import { ensureUploadedFontLoaded } from './uploadedFonts.js';

export const MATCH_CACHE_KEY = 'mp_font_match_cache_v1';
export const MATCH_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MATCH_CACHE_MAX = 200;

const memoryMatchCache = new Map(); // normalizedLower -> { expiresAt, value }
const inflightMatches = new Map();  // normalizedLower -> Promise<result>
const inflightLoads = new Map();    // loadKey -> Promise<string | null>
const loadedRemoteFamilies = new Set();

function readStorageCache(storage) {
    if (!storage) return {};
    try {
        const parsed = JSON.parse(storage.getItem(MATCH_CACHE_KEY) || '{}');
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

function writeStorageCache(storage, data) {
    if (!storage) return;
    try {
        const entries = Object.entries(data);
        if (entries.length > MATCH_CACHE_MAX) {
            entries.sort((a, b) => (b[1]?.expiresAt || 0) - (a[1]?.expiresAt || 0));
            data = Object.fromEntries(entries.slice(0, MATCH_CACHE_MAX));
        }
        storage.setItem(MATCH_CACHE_KEY, JSON.stringify(data));
    } catch { /* quota/private mode */ }
}

function getDefaultStorage() {
    try { return globalThis.localStorage; } catch { return null; }
}

export function getLoadedRemoteFamilies() {
    return [...loadedRemoteFamilies];
}

export function clearOnlineFontMatchCache(storage = getDefaultStorage()) {
    memoryMatchCache.clear();
    inflightMatches.clear();
    inflightLoads.clear();
    loadedRemoteFamilies.clear();
    try { storage?.removeItem?.(MATCH_CACHE_KEY); } catch { /* ignore */ }
}

/**
 * 低频在线字体匹配（fonts.loli.net > ZeoSeven Fonts）：
 * - 命中内存或 24h localStorage 缓存直接返回（0 服务器请求）
 * - 相同查询并发去重
 * - 仅缓存服务端目录已就绪（catalogReady !== false）的结果
 */
export async function matchOnlineFont(name, {
    fetcher = (q) => client.get('/api/fonts/match', { params: { name: q } }),
    storage = getDefaultStorage(),
    now = () => Date.now()
} = {}) {
    const normalized = normalizeFontFamily(name);
    const key = normalized.toLowerCase();
    if (!key || key.length < 2 || isGenericFontFamily(key)) {
        return { matched: false, skipped: true, catalogReady: true };
    }

    const ts = now();
    const mem = memoryMatchCache.get(key);
    if (mem && mem.expiresAt > ts) {
        return mem.value;
    }

    const stored = readStorageCache(storage);
    const hit = stored[key];
    if (hit && hit.expiresAt > ts && hit.value) {
        memoryMatchCache.set(key, hit);
        return hit.value;
    }

    if (inflightMatches.has(key)) {
        return inflightMatches.get(key);
    }

    const promise = Promise.resolve()
        .then(() => fetcher(normalized))
        .then(res => {
            const result = res && typeof res === 'object'
                ? {
                    matched: Boolean(res.matched),
                    provider: res.provider || null,
                    id: res.id || null,
                    family: res.family || null,
                    displayName: res.displayName || res.family || null,
                    format: res.format || null,
                    url: res.url || null,
                    catalogReady: res.catalogReady !== false,
                    catalogVersion: res.catalogVersion || ''
                }
                : { matched: false, catalogReady: false };

            if (result.catalogReady) {
                const entry = { expiresAt: ts + MATCH_CACHE_TTL_MS, value: result };
                memoryMatchCache.set(key, entry);
                const nextStore = readStorageCache(storage);
                nextStore[key] = entry;
                writeStorageCache(storage, nextStore);
            }
            return result;
        })
        .catch(() => ({ matched: false, catalogReady: false, networkError: true }))
        .finally(() => {
            inflightMatches.delete(key);
        });

    inflightMatches.set(key, promise);
    return promise;
}

export function extractFontFamilyFromCssText(cssText) {
    if (typeof cssText !== 'string' || !cssText) return '';
    const match = cssText.match(/@font-face\s*\{[^}]*?font-family\s*:\s*(?:"([^"]+)"|'([^']+)'|([^;}\n]+))/i);
    const raw = match ? (match[1] || match[2] || match[3] || '') : '';
    return normalizeFontFamily(raw.trim().replace(/^["']|["']$/g, ''));
}

function extractFamilyFromStylesheet(linkEl) {
    try {
        const rules = linkEl?.sheet?.cssRules;
        if (!rules) return '';
        for (const rule of rules) {
            const raw = rule?.style?.getPropertyValue?.('font-family');
            if (raw) {
                const cleaned = normalizeFontFamily(raw.trim().replace(/^["']|["']$/g, ''));
                if (cleaned) return cleaned;
            }
        }
    } catch { /* CORS / SecurityError fallback */ }
    return '';
}

function injectStylesheet(doc, key, url, { crossOrigin = false } = {}) {
    if (!doc?.head || typeof doc.createElement !== 'function') {
        return Promise.resolve(null);
    }
    const existing = doc.head.querySelector?.(`link[data-mp-font-key="${key}"]`);
    if (existing) {
        return Promise.resolve(existing);
    }
    return new Promise((resolve) => {
        const link = doc.createElement('link');
        link.rel = 'stylesheet';
        link.href = url;
        link.dataset.mpFontKey = key;
        if (crossOrigin) link.crossOrigin = 'anonymous';
        let settled = false;
        const finish = (el) => {
            if (settled) return;
            settled = true;
            resolve(el);
        };
        link.onload = () => finish(link);
        link.onerror = () => {
            try { link.remove?.(); } catch { /* ignore */ }
            finish(null);
        };
        doc.head.appendChild(link);
    });
}

function registerLoadedName(name) {
    const cleaned = normalizeFontFamily(name).toLowerCase();
    if (cleaned) loadedRemoteFamilies.add(cleaned);
}

/**
 * 在用户浏览器端直接加载已匹配的字体来源（loli / zeoseven / upload）。
 * 返回最终生效的 CSS font-family 名称（特别是 ZeoSeven 的 result.css 往往声明英文内部名）。
 */
export function loadFontSource(source, {
    doc = globalThis.document,
    FontFaceCtor = globalThis.FontFace,
    fetchFn = globalThis.fetch,
    loadUploaded = ensureUploadedFontLoaded
} = {}) {
    if (!source || typeof source !== 'object') return Promise.resolve(null);

    if (source.provider === 'upload') {
        const key = `upload:${source.id}`;
        if (inflightLoads.has(key)) return inflightLoads.get(key);
        const task = Promise.resolve(loadUploaded(source.id))
            .then(meta => {
                const family = meta?.cssFamily || source.family || null;
                if (family) registerLoadedName(family);
                if (!meta) inflightLoads.delete(key);
                return meta ? family : null;
            })
            .catch(() => {
                inflightLoads.delete(key);
                return null;
            });
        inflightLoads.set(key, task);
        return task;
    }

    if (source.provider === 'loli' && source.url) {
        const key = `loli:${source.family}`;
        if (inflightLoads.has(key)) return inflightLoads.get(key);
        const task = injectStylesheet(doc, key, source.url)
            .then(link => {
                if (!link) {
                    inflightLoads.delete(key);
                    return null;
                }
                registerLoadedName(source.family);
                return source.family;
            });
        inflightLoads.set(key, task);
        return task;
    }

    if (source.provider === 'zeoseven' && source.id && source.url) {
        const key = `zeoseven:${source.id}:${source.format}`;
        if (inflightLoads.has(key)) return inflightLoads.get(key);

        if (source.format === 'woff2') {
            const alias = `mp-zsft-${source.id}`;
            const task = (async () => {
                if (typeof FontFaceCtor === 'function' && doc?.fonts?.add) {
                    try {
                        const face = new FontFaceCtor(alias, `url("${source.url}") format("woff2")`, { display: 'swap' });
                        await face.load();
                        doc.fonts.add(face);
                        registerLoadedName(alias);
                        registerLoadedName(source.displayName);
                        return alias;
                    } catch {
                        inflightLoads.delete(key);
                        return null;
                    }
                }
                if (doc?.head && typeof doc.createElement === 'function') {
                    const style = doc.createElement('style');
                    style.dataset.mpFontKey = key;
                    style.textContent = `@font-face{font-family:"${alias}";src:url("${source.url}") format("woff2");font-display:swap;}`;
                    doc.head.appendChild(style);
                    registerLoadedName(alias);
                    registerLoadedName(source.displayName);
                    return alias;
                }
                inflightLoads.delete(key);
                return null;
            })();
            inflightLoads.set(key, task);
            return task;
        }

        // format === 'css'
        const task = injectStylesheet(doc, key, source.url, { crossOrigin: true })
            .then(async (link) => {
                if (!link) {
                    inflightLoads.delete(key);
                    return null;
                }
                let actualFamily = extractFamilyFromStylesheet(link);
                if (!actualFamily && typeof fetchFn === 'function') {
                    try {
                        const resp = await fetchFn(source.url);
                        if (resp?.ok) {
                            actualFamily = extractFontFamilyFromCssText(await resp.text());
                        }
                    } catch { /* fallback to source.family */ }
                }
                const resolved = actualFamily || source.family || source.displayName || null;
                if (resolved) registerLoadedName(resolved);
                registerLoadedName(source.displayName);
                return resolved;
            });
        inflightLoads.set(key, task);
        return task;
    }

    return Promise.resolve(null);
}
