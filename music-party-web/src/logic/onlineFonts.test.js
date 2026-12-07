import test from 'node:test';
import assert from 'node:assert/strict';
import {
    matchOnlineFont,
    clearOnlineFontMatchCache,
    extractFontFamilyFromCssText,
    loadFontSource
} from './onlineFonts.js';

function fakeStorage() {
    const map = new Map();
    return {
        getItem: (k) => map.get(k) ?? null,
        setItem: (k, v) => map.set(k, v),
        removeItem: (k) => map.delete(k)
    };
}

test('matchOnlineFont skips short/generic names, caches 24h hits/misses, deduplicates concurrent calls, and ignores unready catalog misses', async () => {
    const storage = fakeStorage();
    clearOnlineFontMatchCache(storage);

    let calls = 0;
    const fetcher = async (q) => {
        calls++;
        if (q === 'Cold Boot') return { matched: false, catalogReady: false };
        if (q === '霞鹜文楷') {
            return {
                matched: true,
                provider: 'zeoseven',
                id: '292',
                family: '霞鹜文楷',
                displayName: '霞鹜文楷',
                format: 'css',
                url: 'https://fontsapi.zeoseven.com/292/main/result.css',
                catalogReady: true
            };
        }
        return { matched: false, catalogReady: true };
    };

    // Skips 1-char & generic without calling server
    assert.equal((await matchOnlineFont('a', { fetcher, storage })).skipped, true);
    assert.equal((await matchOnlineFont('serif', { fetcher, storage })).skipped, true);
    assert.equal(calls, 0);

    // Concurrent calls for the same font deduplicate into 1 request
    const [r1, r2] = await Promise.all([
        matchOnlineFont('霞鹜文楷', { fetcher, storage }),
        matchOnlineFont('  霞鹜文楷 ', { fetcher, storage })
    ]);
    assert.equal(calls, 1);
    assert.equal(r1.provider, 'zeoseven');
    assert.equal(r2.id, '292');

    // Subsequent call within 24h hits cache (0 network calls)
    const r3 = await matchOnlineFont('霞鹜文楷', { fetcher, storage });
    assert.equal(calls, 1);
    assert.equal(r3.matched, true);

    // catalogReady: false is NOT cached
    const cold1 = await matchOnlineFont('Cold Boot', { fetcher, storage });
    const cold2 = await matchOnlineFont('Cold Boot', { fetcher, storage });
    assert.equal(cold1.catalogReady, false);
    assert.equal(cold2.catalogReady, false);
    assert.equal(calls, 3);
});

test('extractFontFamilyFromCssText parses real ZeoSeven @font-face declarations', () => {
    assert.equal(
        extractFontFamilyFromCssText('/* comment */@font-face{font-family:"KingHwaOldSong";src:url("./a.woff2");}'),
        'KingHwaOldSong'
    );
    assert.equal(
        extractFontFamilyFromCssText('@font-face{font-family:"Maple Mono NF CN";font-weight:400;}'),
        'Maple Mono NF CN'
    );
});

test('loadFontSource injects loli stylesheet, extracts ZeoSeven CSS family, and loads woff2 via FontFace', async () => {
    clearOnlineFontMatchCache(fakeStorage());

    const links = [];
    const fakeDoc = {
        fonts: new Set(),
        head: {
            querySelector: (sel) => links.find(l => sel.includes(l.dataset.mpFontKey)) || null,
            appendChild(el) {
                links.push(el);
                if (el.dataset.mpFontKey === 'zeoseven:309:css') {
                    el.sheet = {
                        cssRules: [{ style: { getPropertyValue: () => '"KingHwaOldSong"' } }]
                    };
                }
                queueMicrotask(() => el.onload?.());
            }
        },
        createElement(tag) {
            return { tag, dataset: {}, remove() {} };
        }
    };

    const loliFamily = await loadFontSource({
        provider: 'loli',
        family: 'Noto Serif SC',
        format: 'css',
        url: 'https://fonts.loli.net/css2?family=Noto+Serif+SC:wght@400;700&display=swap'
    }, { doc: fakeDoc });
    assert.equal(loliFamily, 'Noto Serif SC');
    assert.equal(links.length, 1);

    // ZeoSeven CSS resolves actual declared font-family from cssRules
    const zsftCssFamily = await loadFontSource({
        provider: 'zeoseven',
        id: '309',
        family: '京华老宋体',
        displayName: '京华老宋体',
        format: 'css',
        url: 'https://fontsapi.zeoseven.com/309/main/result.css'
    }, { doc: fakeDoc });
    assert.equal(zsftCssFamily, 'KingHwaOldSong');

    // ZeoSeven WOFF2 loads directly via FontFace
    class FakeFontFace {
        constructor(family, src) { this.family = family; this.src = src; }
        async load() { return this; }
    }
    const zsftWoff2Family = await loadFontSource({
        provider: 'zeoseven',
        id: '1001',
        displayName: '秋浮繁星体',
        format: 'woff2',
        url: 'https://fontsapi.zeoseven.com/1001/main.woff2'
    }, { doc: fakeDoc, FontFaceCtor: FakeFontFace });
    assert.equal(zsftWoff2Family, 'mp-zsft-1001');
    assert.equal(fakeDoc.fonts.size, 1);
});
