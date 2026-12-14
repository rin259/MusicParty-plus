// Headless Playwright verification for bilingual lyric translation display & settings toggle.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createMockRoomPlugin } from '../scripts/bedside-preview.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
process.chdir(WEB_ROOT);

const server = await createServer({
    root: WEB_ROOT,
    plugins: [createMockRoomPlugin()],
    server: { host: '127.0.0.1', port: 0, open: false, proxy: {} }
});

let browser;
try {
    await server.listen();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    browser = await chromium.launch({
        headless: true,
        ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
        args: ['--no-sandbox']
    });

    const context = await browser.newContext({
        userAgent: DESKTOP_UA,
        viewport: { width: 1440, height: 900 },
        colorScheme: 'dark'
    });
    await context.route('https://fonts.googleapis.com/**', route => route.abort());
    await context.route('https://fonts.gstatic.com/**', route => route.abort());
    await context.addInitScript(() => {
        localStorage.setItem('mp_tutorial_done_v1', 'true');
        localStorage.setItem('mp_username', 'Tester');
    });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    await page.goto(`${origin}/?room=bedside-demo`);
    await page.waitForSelector('.lyric-stage-row', { timeout: 10000 });

    // 1. Normal Desktop Mode:
    // Wait until a line with translation becomes active (e.g. [00:10.00] "We can't stop validating" / "我们总是在寻求验证")
    await page.waitForFunction(() => {
        const rows = [...document.querySelectorAll('.lyric-stage-row')];
        return rows.some(r => r.dataset.active === 'true' && r.dataset.translation === 'true');
    }, { timeout: 10000 });

    const normalChecks = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.lyric-stage-row')].map(el => ({
            text: el.textContent?.replace(/^>/, '').trim(),
            active: el.dataset.active === 'true',
            translation: el.dataset.translation === 'true',
            color: getComputedStyle(el).color,
            wordTokens: el.querySelectorAll('.word-sync-token').length,
            wordStates: [...el.querySelectorAll('.word-sync-token')].map(w => w.dataset.wordState)
        }));
        const activeRows = rows.filter(r => r.active);
        const untranslatedIdx = rows.findIndex(r => r.text === 'Almost like a kink');
        const nextAfterUntranslated = untranslatedIdx >= 0 ? rows[untranslatedIdx + 1] : null;
        return { rows, activeRows, untranslatedIdx, nextAfterUntranslated };
    });

    assert.equal(normalChecks.activeRows.length, 2, `Expected primary + translation active simultaneously, got ${JSON.stringify(normalChecks.activeRows)}`);
    assert.equal(normalChecks.activeRows[0].translation, false);
    assert.equal(normalChecks.activeRows[1].translation, true);
    assert.ok(normalChecks.activeRows[0].wordTokens > 1, 'Normal mode active primary row must render word-sync tokens');
    assert.equal(normalChecks.activeRows[1].wordTokens, 0, 'Translation row must never render word-sync tokens');
    // Wait briefly so at least one word finishes sweeping and becomes lit in normal mode
    await page.waitForFunction(() => {
        return document.querySelectorAll('.lyric-stage-row[data-active="true"] .word-sync-token[data-word-state="lit"]').length > 0;
    }, { timeout: 5000 });
    assert.ok(normalChecks.untranslatedIdx >= 0, 'Untranslated line "Almost like a kink" must appear');
    assert.equal(normalChecks.nextAfterUntranslated?.translation, false, 'Empty tlyric line must not render a translation row');
    assert.notEqual(
        normalChecks.activeRows[1].color,
        'rgb(248, 250, 252)',
        `Translation row in normal mode must remain muted color, got ${normalChecks.activeRows[1].color}`
    );

    // 2. Bedside Immersive Mode: left-aligned below primary, muted color, word-synced primary
    await page.getByRole('button', { name: '打开菜单' }).click();
    await page.getByRole('button', { name: '进入壁纸模式' }).click();
    await page.waitForSelector('.bedside-stage');
    await page.waitForSelector('.bedside-lyric-row.is-active .bedside-lyric-secondary', { timeout: 10000 });
    await page.waitForTimeout(300);

    const bedsideChecks = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.bedside-lyric-row')];
        const activeRow = rows.find(r => r.dataset.active === 'true');
        const pri = activeRow?.querySelector('.bedside-lyric-primary');
        const sec = activeRow?.querySelector('.bedside-lyric-secondary');
        const priRect = pri?.getBoundingClientRect();
        const secRect = sec?.getBoundingClientRect();
        const priStyle = pri ? getComputedStyle(pri) : null;
        const secStyle = sec ? getComputedStyle(sec) : null;
        const wordTokens = [...(pri?.querySelectorAll('.word-sync-token') || [])];

        const untranslatedRow = rows.find(r => r.querySelector('.bedside-lyric-primary')?.textContent?.trim() === 'Almost like a kink');
        return {
            priLeft: priRect?.left ?? 0,
            secLeft: secRect?.left ?? 0,
            priBottom: priRect?.bottom ?? 0,
            secTop: secRect?.top ?? 0,
            priFontSize: parseFloat(priStyle?.fontSize || '0'),
            secFontSize: parseFloat(secStyle?.fontSize || '0'),
            priColor: priStyle?.color,
            secColor: secStyle?.color,
            secWordTokens: sec?.querySelectorAll('.word-sync-token').length ?? 0,
            wordStates: wordTokens.map(w => w.dataset.wordState),
            firstWordBgImage: wordTokens[0] ? getComputedStyle(wordTokens[0]).backgroundImage : null,
            firstWordTransition: wordTokens[0] ? getComputedStyle(wordTokens[0]).transitionProperty : null,
            untranslatedFound: Boolean(untranslatedRow),
            untranslatedHasSec: Boolean(untranslatedRow?.querySelector('.bedside-lyric-secondary'))
        };
    });

    assert.ok(Math.abs(bedsideChecks.secLeft - bedsideChecks.priLeft) <= 1.5, `Bedside translation must left-align with primary (${bedsideChecks.secLeft} vs ${bedsideChecks.priLeft})`);
    assert.ok(bedsideChecks.secTop >= bedsideChecks.priBottom - 2, 'Bedside translation must sit below primary');
    assert.ok(bedsideChecks.secFontSize > 0 && bedsideChecks.secFontSize < bedsideChecks.priFontSize, `Bedside translation (${bedsideChecks.secFontSize}px) must be smaller than primary (${bedsideChecks.priFontSize}px)`);
    assert.notEqual(bedsideChecks.secColor, bedsideChecks.priColor, `Bedside translation must use muted color instead of highlighted primary (${bedsideChecks.secColor})`);
    assert.equal(bedsideChecks.secWordTokens, 0, 'Bedside translation must not render word-sync tokens');
    assert.ok(bedsideChecks.wordStates.length > 1, 'Bedside active primary row must render word-sync tokens');
    assert.ok(bedsideChecks.wordStates.includes('lit'), `Bedside word-sync must light up words, got ${JSON.stringify(bedsideChecks.wordStates)}`);
    assert.equal(bedsideChecks.firstWordBgImage, 'none', `Word-sync token should use color fade instead of gradient sweep, got ${bedsideChecks.firstWordBgImage}`);
    assert.ok(String(bedsideChecks.firstWordTransition).includes('color'), `Word-sync token should transition color smoothly, got ${bedsideChecks.firstWordTransition}`);
    assert.equal(bedsideChecks.untranslatedFound, true, 'Untranslated line must appear in Bedside slice');
    assert.equal(bedsideChecks.untranslatedHasSec, false, 'Untranslated line must not render .bedside-lyric-secondary');

    // 3. Portrait Mode: centered muted translation below primary, word-synced primary
    await page.setViewportSize({ width: 440, height: 956 });
    await page.waitForSelector('.bedside-lyrics-viewport.is-portrait');
    await page.waitForFunction(() => {
        const active = document.querySelector('.bedside-lyrics-viewport.is-portrait .bedside-lyric-row.is-active');
        return Boolean(active?.querySelector('.bedside-lyric-secondary'));
    }, { timeout: 10000 });
    await page.waitForTimeout(300);

    const portraitChecks = await page.evaluate(() => {
        const active = document.querySelector('.bedside-lyrics-viewport.is-portrait .bedside-lyric-row.is-active');
        const pri = active?.querySelector('.bedside-lyric-primary');
        const sec = active?.querySelector('.bedside-lyric-secondary');
        const priRect = pri?.getBoundingClientRect();
        const secRect = sec?.getBoundingClientRect();
        const wordTokens = [...(pri?.querySelectorAll('.word-sync-token') || [])];
        return {
            priCenterX: priRect ? priRect.left + priRect.width / 2 : 0,
            secCenterX: secRect ? secRect.left + secRect.width / 2 : 0,
            priBottom: priRect?.bottom ?? 0,
            secTop: secRect?.top ?? 0,
            priFontSize: parseFloat(getComputedStyle(pri).fontSize),
            secFontSize: parseFloat(getComputedStyle(sec).fontSize),
            priColor: getComputedStyle(pri).color,
            secColor: getComputedStyle(sec).color,
            secWordTokens: sec?.querySelectorAll('.word-sync-token').length ?? 0,
            wordStates: wordTokens.map(w => w.dataset.wordState)
        };
    });

    assert.ok(Math.abs(portraitChecks.secCenterX - portraitChecks.priCenterX) <= 2, `Portrait translation must be centered (${portraitChecks.secCenterX} vs ${portraitChecks.priCenterX})`);
    assert.ok(portraitChecks.secTop >= portraitChecks.priBottom - 2, 'Portrait translation must sit below primary');
    assert.ok(portraitChecks.secFontSize > 0 && portraitChecks.secFontSize < portraitChecks.priFontSize, 'Portrait translation must be smaller than primary');
    assert.notEqual(portraitChecks.secColor, portraitChecks.priColor, 'Portrait translation must remain muted');
    assert.equal(portraitChecks.secWordTokens, 0, 'Portrait translation must not render word-sync tokens');
    assert.ok(portraitChecks.wordStates.length > 1, 'Portrait active primary row must render word-sync tokens');

    // 4. Settings checkbox in bottom-right of Lyric font box: preview, cancel, save+reload, reset
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => {
        // Exit wallpaper mode back to desktop normal view
        const btn = document.querySelector('button[title="退出壁纸模式"], button[aria-label="退出壁纸模式"]');
        if (btn) btn.click();
    });
    // Fallback: reload clean desktop view if header button wasn't revealed via hover
    await page.goto(`${origin}/?room=bedside-demo`);
    await page.waitForFunction(() => {
        const rows = [...document.querySelectorAll('.lyric-stage-row')];
        return rows.some(r => r.dataset.translation === 'true');
    }, { timeout: 10000 });

    await page.getByRole('button', { name: '打开菜单', exact: true }).click();
    await page.getByRole('button', { name: '外观', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '外观与主题' });
    await dialog.waitFor();

    const checkbox = dialog.getByLabel('显示歌词翻译', { exact: true });
    const wordSyncCheckbox = dialog.getByLabel('逐字歌词', { exact: true });
    assert.equal(await checkbox.isChecked(), true, 'Translation toggle must default to checked');
    assert.equal(await wordSyncCheckbox.isChecked(), true, 'Word-sync toggle must default to checked');

    const boxGeometry = await dialog.evaluate(() => {
        const lyricInput = document.querySelector('#font-input-lyric');
        const card = lyricInput?.closest('div.border.bg-medical-50');
        const labels = [...(card?.querySelectorAll('label') || [])];
        const wordLabel = labels.find(el => el.textContent?.includes('逐字歌词'));
        const transLabel = labels.find(el => el.textContent?.includes('显示歌词翻译'));
        const cardRect = card?.getBoundingClientRect();
        const wordRect = wordLabel?.getBoundingClientRect();
        const transRect = transLabel?.getBoundingClientRect();
        return {
            hasCard: Boolean(card),
            hasWordLabel: Boolean(wordLabel),
            hasTransLabel: Boolean(transLabel),
            cardRight: cardRect?.right ?? 0,
            cardBottom: cardRect?.bottom ?? 0,
            cardCenterX: cardRect ? cardRect.left + cardRect.width / 2 : 0,
            cardCenterY: cardRect ? cardRect.top + cardRect.height / 2 : 0,
            wordTop: wordRect?.top ?? 0,
            wordRight: wordRect?.right ?? 0,
            wordCenterY: wordRect ? wordRect.top + wordRect.height / 2 : 0,
            transTop: transRect?.top ?? 0,
            transLeft: transRect?.left ?? 0,
            transRight: transRect?.right ?? 0,
            transBottom: transRect?.bottom ?? 0,
            transCenterX: transRect ? transRect.left + transRect.width / 2 : 0,
            transCenterY: transRect ? transRect.top + transRect.height / 2 : 0
        };
    });
    assert.equal(boxGeometry.hasCard, true, 'Lyric font card must exist');
    assert.equal(boxGeometry.hasWordLabel, true, 'Word-sync checkbox label must exist inside lyric font card');
    assert.equal(boxGeometry.hasTransLabel, true, 'Translation checkbox label must exist inside lyric font card');
    assert.ok(boxGeometry.wordCenterY > boxGeometry.cardCenterY, 'Word-sync checkbox must sit in bottom half of lyric font card');
    assert.ok(boxGeometry.transCenterX > boxGeometry.cardCenterX, 'Translation checkbox must sit in right half of lyric font card');
    assert.ok(boxGeometry.transCenterY > boxGeometry.cardCenterY, 'Translation checkbox must sit in bottom half of lyric font card');
    assert.ok(Math.abs(boxGeometry.wordTop - boxGeometry.transTop) <= 4, 'Word-sync checkbox must share the same row as translation checkbox');
    assert.ok(boxGeometry.wordRight <= boxGeometry.transLeft, 'Word-sync checkbox must sit to the left of translation checkbox');
    assert.ok(boxGeometry.cardRight - boxGeometry.transRight <= 24 && boxGeometry.cardBottom - boxGeometry.transBottom <= 24, 'Translation checkbox must sit in bottom-right corner of lyric font card');

    // Preview uncheck hides translations and disables word-sync tokens immediately
    await checkbox.uncheck();
    await page.waitForFunction(() => document.querySelectorAll('.lyric-stage-row[data-translation="true"]').length === 0);
    await wordSyncCheckbox.uncheck();
    await page.waitForFunction(() => document.querySelectorAll('.lyric-stage-row[data-active="true"] .word-sync-token').length === 0);

    // Lyric time offset adjustments: unbounded +0.5s / -0.5s / reset, plus live advance check
    const offsetMinusBtn = dialog.getByRole('button', { name: '歌词延后 0.5 秒', exact: true });
    const offsetPlusBtn = dialog.getByRole('button', { name: '歌词提前 0.5 秒', exact: true });
    const offsetResetBtn = dialog.locator('button:has-text("还原")');
    const offsetReadout = dialog.locator('[data-lyric-offset-value]');
    assert.equal(await offsetReadout.textContent(), '0.0s');
    assert.equal(await offsetResetBtn.isDisabled(), true);

    const activeTextBeforeOffset = await page.locator('.lyric-stage-row[data-active="true"]').first().textContent();
    for (let i = 0; i < 10; i++) await offsetPlusBtn.click();
    assert.equal(await offsetReadout.textContent(), '+5.0s', 'Lyric offset must support arbitrary positive adjustments');
    assert.equal(await offsetResetBtn.isDisabled(), false);
    await page.waitForTimeout(100);
    const activeTextAfterPlus = await page.locator('.lyric-stage-row[data-active="true"]').first().textContent();
    assert.notEqual(activeTextAfterPlus, activeTextBeforeOffset, 'Positive lyric offset (+5.0s) must advance active lyric line');

    for (let i = 0; i < 14; i++) await offsetMinusBtn.click();
    assert.equal(await offsetReadout.textContent(), '-2.0s', 'Lyric offset must support arbitrary negative adjustments');
    await offsetResetBtn.click();
    assert.equal(await offsetReadout.textContent(), '0.0s');
    assert.equal(await offsetResetBtn.isDisabled(), true);

    await offsetPlusBtn.click();
    assert.equal(await offsetReadout.textContent(), '+0.5s');
    assert.equal(await page.evaluate(() => localStorage.getItem('mp_lyric_settings')), null, 'Preview must not persist');

    // Escape cancels preview and restores both translations and word-sync tokens
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() =>
        document.querySelectorAll('.lyric-stage-row[data-translation="true"]').length > 0
        && document.querySelectorAll('.lyric-stage-row[data-active="true"] .word-sync-token').length > 1
    );

    // Uncheck both + adjust offset (-1.5s) + Save persists across reload
    await page.getByRole('button', { name: '打开菜单', exact: true }).click();
    await page.getByRole('button', { name: '外观', exact: true }).click();
    await dialog.waitFor();
    assert.equal(await offsetReadout.textContent(), '0.0s', 'Canceled offset preview must revert on reopen');
    await checkbox.uncheck();
    await wordSyncCheckbox.uncheck();
    for (let i = 0; i < 3; i++) await offsetMinusBtn.click();
    assert.equal(await offsetReadout.textContent(), '-1.5s');
    await dialog.getByRole('button', { name: '保存设置', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(
        await page.evaluate(() => JSON.parse(localStorage.getItem('mp_lyric_settings'))),
        { showTranslation: false, wordSynced: false, timeOffsetMs: -1500 }
    );

    await page.reload();
    await page.waitForSelector('.lyric-stage-row', { timeout: 10000 });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.lyric-stage-row[data-translation="true"]').count(), 0, 'Saved disabled translation must persist across reload');
    assert.equal(await page.locator('.lyric-stage-row[data-active="true"] .word-sync-token').count(), 0, 'Saved disabled word-sync must persist across reload');

    // Reset default restores enabled state for both toggles and 0.0s offset
    await page.getByRole('button', { name: '打开菜单', exact: true }).click();
    await page.getByRole('button', { name: '外观', exact: true }).click();
    await dialog.waitFor();
    assert.equal(await checkbox.isChecked(), false);
    assert.equal(await wordSyncCheckbox.isChecked(), false);
    assert.equal(await offsetReadout.textContent(), '-1.5s');
    await dialog.getByRole('contentinfo').getByRole('button', { name: '恢复默认', exact: true }).click();
    assert.equal(await checkbox.isChecked(), true);
    assert.equal(await wordSyncCheckbox.isChecked(), true);
    assert.equal(await offsetReadout.textContent(), '0.0s');
    await dialog.getByRole('button', { name: '保存设置', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() =>
        document.querySelectorAll('.lyric-stage-row[data-translation="true"]').length > 0
        && document.querySelectorAll('.lyric-stage-row[data-active="true"] .word-sync-token').length > 1
    );

    // Unused ANDROID_UA check silenced only if needed; ensure zero page errors
    assert.ok(ANDROID_UA.length > 0);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ Lyric translation Playwright verification passed');
} finally {
    await browser?.close();
    await server.close();
}
