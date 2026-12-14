// Headless Playwright verification for portrait volume control aligned below the lyric box
// across portrait normal mode and portrait immersive mode.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createMockRoomPlugin } from '../scripts/bedside-preview.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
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

    // 1. Portrait Normal Mode (mobile viewport, wallpaper off)
    {
        const context = await browser.newContext({
            userAgent: MOBILE_UA,
            viewport: { width: 390, height: 844 },
            colorScheme: 'dark'
        });
        await context.route('https://fonts.googleapis.com/**', route => route.abort());
        await context.route('https://fonts.gstatic.com/**', route => route.abort());
        await context.addInitScript(() => {
            localStorage.setItem('mp_tutorial_done_v1', 'true');
            localStorage.setItem('mp_username', 'PortraitTester');
        });

        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));

        await page.goto(`${origin}/?room=bedside-demo`);
        await page.waitForSelector('[data-portrait-lyric-box]', { timeout: 10000 });
        await page.waitForSelector('[data-portrait-volume]', { timeout: 10000 });

        const checkNormal = await page.evaluate(() => {
            const box = document.querySelector('[data-portrait-lyric-box]');
            const vol = document.querySelector('[data-portrait-volume]');
            const boxRect = box?.getBoundingClientRect();
            const volRect = vol?.getBoundingClientRect();
            return {
                hasRange: Boolean(vol?.querySelector('input.mp-range')),
                hasMuteBtn: Boolean(vol?.querySelector('button')),
                percent: vol?.querySelector('span')?.textContent?.trim(),
                boxLeft: boxRect?.left ?? 0,
                boxRight: boxRect?.right ?? 0,
                boxBottom: boxRect?.bottom ?? 0,
                volLeft: volRect?.left ?? 0,
                volRight: volRect?.right ?? 0,
                volTop: volRect?.top ?? 0
            };
        });

        assert.equal(checkNormal.hasRange, true, 'Portrait normal mode must show volume range slider');
        assert.equal(checkNormal.hasMuteBtn, true, 'Portrait normal mode must show mute button');
        assert.equal(checkNormal.percent, '50%');
        assert.ok(Math.abs(checkNormal.volLeft - checkNormal.boxLeft) <= 1.5, `Left alignment mismatch (${checkNormal.volLeft} vs ${checkNormal.boxLeft})`);
        assert.ok(Math.abs(checkNormal.volRight - checkNormal.boxRight) <= 1.5, `Right alignment mismatch (${checkNormal.volRight} vs ${checkNormal.boxRight})`);
        assert.ok(checkNormal.volTop >= checkNormal.boxBottom - 1, 'Portrait volume bar must sit below lyric box');

        // Adjust slider -> updates percentage & persists to mp_volume
        await page.locator('[data-portrait-volume] input.mp-range').fill('0.8');
        await page.waitForFunction(() => document.querySelector('[data-portrait-volume] span')?.textContent?.trim() === '80%');
        assert.equal(await page.evaluate(() => localStorage.getItem('mp_volume')), '0.8');

        // Toggle mute & unmute
        await page.locator('[data-portrait-volume] button').click();
        assert.equal((await page.locator('[data-portrait-volume] span').textContent())?.trim(), '0%');
        await page.locator('[data-portrait-volume] button').click();
        assert.equal((await page.locator('[data-portrait-volume] span').textContent())?.trim(), '80%');

        assert.deepEqual(errors, []);
        await context.close();
    }

    // 2. Desktop -> Bedside Landscape -> Portrait Immersive Mode (440x956 and wide portrait 700x1100)
    {
        const context = await browser.newContext({
            userAgent: DESKTOP_UA,
            viewport: { width: 1440, height: 900 },
            colorScheme: 'dark'
        });
        await context.route('https://fonts.googleapis.com/**', route => route.abort());
        await context.route('https://fonts.gstatic.com/**', route => route.abort());
        await context.addInitScript(() => {
            localStorage.setItem('mp_tutorial_done_v1', 'true');
            localStorage.setItem('mp_username', 'DesktopTester');
        });

        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));

        await page.goto(`${origin}/?room=bedside-demo`);
        await page.waitForSelector('.lyric-stage-row', { timeout: 10000 });
        assert.equal(await page.locator('[data-portrait-volume]').count(), 0, 'Desktop normal mode must not render portrait volume bar');

        // Enter Bedside landscape
        await page.getByRole('button', { name: '打开菜单' }).click();
        await page.getByRole('button', { name: '进入壁纸模式' }).click();
        await page.waitForSelector('.bedside-stage');
        assert.equal(await page.locator('[data-portrait-volume]').count(), 0, 'Bedside landscape must not render portrait volume bar');

        // Resize to portrait immersive (440x956)
        await page.setViewportSize({ width: 440, height: 956 });
        await page.waitForSelector('.wallpaper-console-compact');
        await page.waitForSelector('[data-portrait-volume]');

        const checkPortraitImmersive = await page.evaluate(() => {
            const box = document.querySelector('[data-portrait-lyric-box]');
            const vol = document.querySelector('[data-portrait-volume]');
            const boxRect = box?.getBoundingClientRect();
            const volRect = vol?.getBoundingClientRect();
            return {
                hasBedsideInteractive: vol?.hasAttribute('data-bedside-interactive'),
                boxLeft: boxRect?.left ?? 0,
                boxRight: boxRect?.right ?? 0,
                boxBottom: boxRect?.bottom ?? 0,
                volLeft: volRect?.left ?? 0,
                volRight: volRect?.right ?? 0,
                volTop: volRect?.top ?? 0
            };
        });
        assert.equal(checkPortraitImmersive.hasBedsideInteractive, true, 'Portrait immersive volume must keep data-bedside-interactive');
        assert.ok(Math.abs(checkPortraitImmersive.volLeft - checkPortraitImmersive.boxLeft) <= 1.5);
        assert.ok(Math.abs(checkPortraitImmersive.volRight - checkPortraitImmersive.boxRight) <= 1.5);
        assert.ok(checkPortraitImmersive.volTop >= checkPortraitImmersive.boxBottom - 1);

        await page.locator('[data-portrait-volume] input.mp-range').fill('0.35');
        assert.equal((await page.locator('[data-portrait-volume] span').textContent())?.trim(), '35%');

        // Wide portrait immersive (700x1100)
        await page.setViewportSize({ width: 700, height: 1100 });
        await page.waitForSelector('.wallpaper-console-compact [data-portrait-volume]');
        const checkWidePortrait = await page.evaluate(() => {
            const box = document.querySelector('[data-portrait-lyric-box]');
            const vol = document.querySelector('[data-portrait-volume]');
            const boxRect = box?.getBoundingClientRect();
            const volRect = vol?.getBoundingClientRect();
            return {
                boxLeft: boxRect?.left ?? 0,
                boxRight: boxRect?.right ?? 0,
                volLeft: volRect?.left ?? 0,
                volRight: volRect?.right ?? 0
            };
        });
        assert.ok(Math.abs(checkWidePortrait.volLeft - checkWidePortrait.boxLeft) <= 1.5);
        assert.ok(Math.abs(checkWidePortrait.volRight - checkWidePortrait.boxRight) <= 1.5);

        assert.deepEqual(errors, []);
        await context.close();
    }

    console.log('✔ Portrait volume Playwright verification passed');
} finally {
    await browser?.close();
    await server.close();
}
