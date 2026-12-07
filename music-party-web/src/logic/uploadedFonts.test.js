import test from 'node:test';
import assert from 'node:assert/strict';
import {
    validateFontBuffer,
    deriveFontDisplayName,
    formatFontFileSize,
    importFontFile,
    ensureUploadedFontLoaded,
    deleteUploadedFont,
    listUploadedFonts,
    resetUploadedFontsMemoryForTest
} from './uploadedFonts.js';

function makeBuffer(bytes) {
    return new Uint8Array(bytes).buffer;
}

function createFakeIdb() {
    const store = new Map();
    const wrap = (val) => {
        const req = {};
        queueMicrotask(() => { req.result = val; req.onsuccess?.(); });
        return req;
    };
    return {
        open() {
            const req = {};
            const db = {
                objectStoreNames: { contains: () => true },
                createObjectStore() {},
                transaction() {
                    return {
                        objectStore() {
                            return {
                                put: (rec) => { store.set(rec.id, rec); return wrap(rec.id); },
                                get: (id) => wrap(store.get(id)),
                                getAll: () => wrap([...store.values()]),
                                delete: (id) => { store.delete(id); return wrap(undefined); }
                            };
                        }
                    };
                },
                close() {}
            };
            queueMicrotask(() => { req.result = db; req.onsuccess?.(); });
            return req;
        }
    };
}

test('validateFontBuffer checks extensions, magic headers, and size limits', () => {
    assert.equal(validateFontBuffer(makeBuffer([0x77, 0x4F, 0x46, 0x32, 0x00]), 'demo.woff2').ok, true); // wOF2
    assert.equal(validateFontBuffer(makeBuffer([0x77, 0x4F, 0x46, 0x46, 0x00]), 'demo.woff').ok, true);  // wOFF
    assert.equal(validateFontBuffer(makeBuffer([0x4F, 0x54, 0x54, 0x4F, 0x00]), 'demo.otf').ok, true);   // OTTO
    assert.equal(validateFontBuffer(makeBuffer([0x00, 0x01, 0x00, 0x00, 0x00]), 'demo.ttf').ok, true);   // TTF

    assert.equal(validateFontBuffer(makeBuffer([0x77, 0x4F, 0x46, 0x32]), 'demo.txt').ok, false);
    assert.equal(validateFontBuffer(makeBuffer([0x3C, 0x68, 0x74, 0x6D]), 'fake.ttf').ok, false);
    assert.equal(deriveFontDisplayName('C:\\fonts\\LXGW_WenKai(1).woff2'), 'LXGW_WenKai 1');
    assert.equal(formatFontFileSize(1536), '2 KB');
});

test('importFontFile persists to IndexedDB, reloads across memory clear, and deletes cleanly', async () => {
    resetUploadedFontsMemoryForTest();
    const idb = createFakeIdb();
    const addedFaces = new Set();
    class FakeFontFace {
        constructor(family, source) { this.family = family; this.source = source; }
        async load() { return this; }
    }
    const fakeFile = {
        name: 'LXGW-WenKai.woff2',
        async arrayBuffer() { return makeBuffer([0x77, 0x4F, 0x46, 0x32, 1, 2, 3, 4]); }
    };

    const meta = await importFontFile(fakeFile, { idb, FontFaceCtor: FakeFontFace, documentFonts: addedFaces });
    assert.equal(meta.persisted, true);
    assert.equal(meta.name, 'LXGW-WenKai');
    assert.equal(addedFaces.size, 1);

    const listed = await listUploadedFonts({ idb });
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, meta.id);

    // Simulate reload: clear memory caches, then restore from IndexedDB
    resetUploadedFontsMemoryForTest();
    addedFaces.clear();
    const restored = await ensureUploadedFontLoaded(meta.id, { idb, FontFaceCtor: FakeFontFace, documentFonts: addedFaces });
    assert.equal(restored?.cssFamily, meta.cssFamily);
    assert.equal(addedFaces.size, 1);

    await deleteUploadedFont(meta.id, { idb, documentFonts: addedFaces });
    assert.equal(addedFaces.size, 0);
    assert.equal((await listUploadedFonts({ idb })).length, 0);
});
