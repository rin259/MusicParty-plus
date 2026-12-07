import test from 'node:test';
import assert from 'node:assert/strict';
import { supportsLocalFontAccess, queryInstalledFontFamilies, isFontInInstalledList, detectLocalFont } from './localFonts.js';

test('supportsLocalFontAccess checks window.queryLocalFonts safely', () => {
    assert.equal(supportsLocalFontAccess({}), false);
    assert.equal(supportsLocalFontAccess({ queryLocalFonts: async () => [] }), true);
});

test('queryInstalledFontFamilies deduplicates, sanitizes, sorts, and handles denial gracefully', async () => {
    const ok = await queryInstalledFontFamilies({
        queryLocalFonts: async () => [
            { family: 'Consolas' },
            { family: 'Arial' },
            { family: 'Consolas' },
            { family: 'Bad;url(x)' },
            { family: '  PingFang   SC  ' }
        ]
    });
    assert.equal(ok.error, '');
    assert.deepEqual(ok.families, ['Arial', 'Consolas', 'PingFang SC']);

    const denied = await queryInstalledFontFamilies({
        queryLocalFonts: async () => {
            const err = new Error('denied');
            err.name = 'NotAllowedError';
            throw err;
        }
    });
    assert.deepEqual(denied.families, []);
    assert.ok(denied.error.includes('权限'));

    const unsupported = await queryInstalledFontFamilies({});
    assert.deepEqual(unsupported.families, []);
    assert.ok(unsupported.error.includes('不支持'));
});

test('detectLocalFont prioritizes generic families and installed list, and ignores page WebFonts', () => {
    assert.equal(isFontInInstalledList('pingfang sc', ['PingFang SC', 'Consolas']), true);
    assert.equal(isFontInInstalledList('Unknown', ['PingFang SC']), false);

    assert.equal(detectLocalFont('serif', { doc: null }), true);
    assert.equal(detectLocalFont('system-ui', { doc: null }), true);
    assert.equal(detectLocalFont('Consolas', { installedFonts: ['Consolas'], doc: null }), true);

    // Ignored page WebFonts or document.fonts loaded faces must not be misclassified as local OS fonts
    const fakeDoc = {
        fonts: [{ family: '"LXGW WenKai"', status: 'loaded' }],
        createElement: () => ({
            getContext: () => ({
                measureText: () => ({ width: 999 })
            })
        })
    };
    assert.equal(detectLocalFont('Noto Sans SC', { doc: fakeDoc }), false);
    assert.equal(detectLocalFont('LXGW WenKai', { doc: fakeDoc }), false);
});
