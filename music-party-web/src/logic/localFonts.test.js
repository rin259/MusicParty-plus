import test from 'node:test';
import assert from 'node:assert/strict';
import { supportsLocalFontAccess, queryInstalledFontFamilies } from './localFonts.js';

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
