import { normalizeFontFamily } from './theme.js';

export const UPLOADED_FONTS_DB = 'mp_custom_fonts_v1';
export const UPLOADED_FONTS_STORE = 'fonts';
export const ALLOWED_FONT_EXTENSIONS = ['.ttf', '.otf', '.woff', '.woff2'];
export const MAX_FONT_FILE_BYTES = 30 * 1024 * 1024; // 30 MB

const sessionStore = new Map(); // id -> record (including buffer)
const loadedFaces = new Map();  // id -> FontFace

export function formatFontFileSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function deriveFontDisplayName(fileName = '') {
    const base = String(fileName || '')
        .replace(/^.*[\\/]/, '')
        .replace(/\.[^.]+$/, '')
        .replace(/[^\p{L}\p{N}\s._+-]+/gu, ' ')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 80);
    return normalizeFontFamily(base) || 'Custom Font';
}

export function validateFontBuffer(buffer, fileName = '') {
    const lowerName = String(fileName || '').toLowerCase();
    const hasAllowedExt = ALLOWED_FONT_EXTENSIONS.some(ext => lowerName.endsWith(ext));
    if (!hasAllowedExt) {
        return { ok: false, error: '仅支持导入 .ttf、.otf、.woff、.woff2 格式的字体文件。' };
    }
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 4) {
        return { ok: false, error: '字体文件内容为空或无法读取。' };
    }
    if (buffer.byteLength > MAX_FONT_FILE_BYTES) {
        return { ok: false, error: '字体文件过大（最大支持 30 MB）。' };
    }
    const bytes = new Uint8Array(buffer, 0, 4);
    const sig = (bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3];
    const isTtf = sig === 0x00010000 || sig === 0x74727565; // \0\1\0\0 or 'true'
    const isOtf = sig === 0x4F54544F; // 'OTTO'
    const isWoff = sig === 0x774F4646; // 'wOFF'
    const isWoff2 = sig === 0x774F4632; // 'wOF2'
    if (!isTtf && !isOtf && !isWoff && !isWoff2) {
        return { ok: false, error: '文件头校验失败：不是有效的字体文件。' };
    }
    return { ok: true, error: '' };
}

function openDb(idb = globalThis.indexedDB) {
    if (!idb || typeof idb.open !== 'function') return Promise.resolve(null);
    return new Promise((resolve, reject) => {
        try {
            const req = idb.open(UPLOADED_FONTS_DB, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(UPLOADED_FONTS_STORE)) {
                    db.createObjectStore(UPLOADED_FONTS_STORE, { keyPath: 'id' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
        } catch (err) {
            reject(err);
        }
    });
}

function idbRequest(req) {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
    });
}

function toMeta(record, persisted = true) {
    return {
        id: record.id,
        name: record.name,
        cssFamily: record.cssFamily,
        fileName: record.fileName,
        size: record.size,
        createdAt: record.createdAt,
        persisted
    };
}

function makeUploadId() {
    const rand = Math.random().toString(36).slice(2, 8);
    return `uf_${Date.now().toString(36)}_${rand}`;
}

export async function listUploadedFonts({ idb = globalThis.indexedDB } = {}) {
    const merged = new Map();
    for (const rec of sessionStore.values()) {
        merged.set(rec.id, toMeta(rec, false));
    }
    try {
        const db = await openDb(idb);
        if (db) {
            const tx = db.transaction(UPLOADED_FONTS_STORE, 'readonly');
            const all = await idbRequest(tx.objectStore(UPLOADED_FONTS_STORE).getAll());
            for (const rec of all || []) {
                if (rec?.id && rec?.cssFamily) {
                    merged.set(rec.id, toMeta(rec, true));
                }
            }
            db.close?.();
        }
    } catch { /* fallback to session records */ }
    return [...merged.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function importFontFile(file, {
    idb = globalThis.indexedDB,
    FontFaceCtor = globalThis.FontFace,
    documentFonts = globalThis.document?.fonts
} = {}) {
    if (!file || typeof file.arrayBuffer !== 'function') {
        throw new Error('未选择有效的字体文件。');
    }
    const buffer = await file.arrayBuffer();
    const check = validateFontBuffer(buffer, file.name);
    if (!check.ok) throw new Error(check.error);
    if (typeof FontFaceCtor !== 'function') {
        throw new Error('当前浏览器不支持动态加载本地字体文件。');
    }

    const id = makeUploadId();
    const cssFamily = `mp-upload-${id}`;
    const name = deriveFontDisplayName(file.name);

    let face;
    try {
        face = new FontFaceCtor(cssFamily, buffer, { display: 'swap' });
        await face.load();
    } catch {
        throw new Error('字体文件损坏或当前浏览器不支持该字体格式。');
    }

    documentFonts?.add?.(face);
    loadedFaces.set(id, face);

    const record = {
        id,
        name,
        cssFamily,
        fileName: String(file.name || `${name}.woff2`).slice(0, 120),
        size: buffer.byteLength,
        createdAt: Date.now(),
        buffer
    };
    sessionStore.set(id, record);

    let persisted = false;
    try {
        const db = await openDb(idb);
        if (db) {
            const tx = db.transaction(UPLOADED_FONTS_STORE, 'readwrite');
            await idbRequest(tx.objectStore(UPLOADED_FONTS_STORE).put(record));
            db.close?.();
            persisted = true;
        }
    } catch {
        persisted = false;
    }

    return toMeta(record, persisted);
}

export async function ensureUploadedFontLoaded(id, {
    idb = globalThis.indexedDB,
    FontFaceCtor = globalThis.FontFace,
    documentFonts = globalThis.document?.fonts
} = {}) {
    if (!id) return null;
    if (loadedFaces.has(id)) {
        const rec = sessionStore.get(id);
        return rec ? toMeta(rec, true) : { id, cssFamily: `mp-upload-${id}` };
    }
    let record = sessionStore.get(id) || null;
    if (!record) {
        try {
            const db = await openDb(idb);
            if (db) {
                const tx = db.transaction(UPLOADED_FONTS_STORE, 'readonly');
                record = await idbRequest(tx.objectStore(UPLOADED_FONTS_STORE).get(id));
                db.close?.();
            }
        } catch {
            record = null;
        }
    }
    if (!record?.buffer || typeof FontFaceCtor !== 'function') return null;
    try {
        const face = new FontFaceCtor(record.cssFamily, record.buffer, { display: 'swap' });
        await face.load();
        documentFonts?.add?.(face);
        loadedFaces.set(id, face);
        sessionStore.set(id, record);
        return toMeta(record, true);
    } catch {
        return null;
    }
}

export async function deleteUploadedFont(id, {
    idb = globalThis.indexedDB,
    documentFonts = globalThis.document?.fonts
} = {}) {
    if (!id) return;
    const face = loadedFaces.get(id);
    if (face) {
        try { documentFonts?.delete?.(face); } catch { /* ignore */ }
        loadedFaces.delete(id);
    }
    sessionStore.delete(id);
    try {
        const db = await openDb(idb);
        if (db) {
            const tx = db.transaction(UPLOADED_FONTS_STORE, 'readwrite');
            await idbRequest(tx.objectStore(UPLOADED_FONTS_STORE).delete(id));
            db.close?.();
        }
    } catch { /* ignore */ }
}

export function resetUploadedFontsMemoryForTest() {
    sessionStore.clear();
    loadedFaces.clear();
}
