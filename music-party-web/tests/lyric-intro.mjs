// Headless Playwright verification for:
// 1. Intro "· · ·" row shown before delayed line 0 across desktop, bedside, and portrait modes
// 2. Pure instrumental "纯音乐，请欣赏" without AMLL TTML treated as NO LYRIC across all 3 modes
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createMockRoomPlugin } from '../scripts/bedside-preview.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
process.chdir(WEB_ROOT);

const INTRO_LRC = [
    '{"t":0,"c":[{"tx":"作词: "},{"tx":"rubenmccarter"}]}',
    '{"t":1000,"c":[{"tx":"作曲: "},{"tx":"rubenmccarter"}]}',
    '[00:13.50]总是在追逐什么',
    '[00:17.50]辛苦到无法呼吸',
    '[00:21.50]我们一唱一和'
].join('\n');

const INSTRUMENTAL_LRC = [
    '{"t":0,"c":[{"tx":"作曲: 石进"}]}',
    '[00:00.00] 作曲 : 石进',
    '[99:00.00]纯音乐，请欣赏'
].join('\n');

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

    let activePayload = { lrc: INTRO_LRC, tlyric: '', yrc: '', ytlrc: '', ttml: '' };
    const context = await browser.newContext({
        userAgent: DESKTOP_UA,
        viewport: { width: 1440, height: 900 },
        colorScheme: 'dark'
    });
    await context.route('https://fonts.googleapis.com/**', route => route.abort());
    await context.route('https://fonts.gstatic.com/**', route => route.abort());
    await context.route('**/api/music/lyric/**', route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(activePayload)
    }));
    await context.addInitScript(() => {
        localStorage.setItem('mp_tutorial_done_v1', 'true');
        localStorage.setItem('mp_username', 'IntroTester');
    });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    // Scenario A: Intro "· · ·" before [00:13.50] across Desktop, Bedside, and Portrait modes
    await page.goto(`${origin}/?room=bedside-demo`);
    await page.waitForSelector('.lyric-stage-row[data-active="true"]', { timeout: 10000 });

    const normalIntro = await page.evaluate(() => ({
        activeText: document.querySelector('.lyric-stage-row[data-active="true"]')?.textContent?.replace(/^>/, '').trim(),
        allTexts: [...document.querySelectorAll('.lyric-stage-row')].map(el => el.textContent?.replace(/^>/, '').trim())
    }));
    assert.equal(normalIntro.activeText, '· · ·', `Normal mode must activate "· · ·" during intro, got ${JSON.stringify(normalIntro)}`);
    assert.equal(normalIntro.allTexts.includes('总是在追逐什么'), false, 'Line 0 must not appear before its timestamp in normal mode');

    await page.getByRole('button', { name: '打开菜单' }).click();
    await page.getByRole('button', { name: '进入壁纸模式' }).click();
    await page.waitForSelector('.bedside-stage');
    await page.waitForSelector('.bedside-lyric-row.is-active', { timeout: 10000 });

    const bedsideIntro = await page.evaluate(() => {
        const active = document.querySelector('.bedside-lyric-row.is-active');
        const next = document.querySelector('.bedside-lyric-row[data-distance="1"]');
        return {
            hasDotsContainer: Boolean(active?.querySelector('.bedside-intro-dots')),
            dotCount: active?.querySelectorAll('.bedside-intro-dot').length ?? 0,
            activeDistance: active?.dataset.distance,
            nextText: next?.querySelector('.bedside-lyric-primary')?.textContent?.trim(),
            nextActive: next?.dataset.active
        };
    });
    assert.equal(bedsideIntro.hasDotsContainer, true, 'Bedside immersive mode must render custom .bedside-intro-dots');
    assert.equal(bedsideIntro.dotCount, 3, 'Bedside immersive mode must render exactly 3 drawn intro circles');
    assert.equal(bedsideIntro.activeDistance, '0');
    assert.equal(bedsideIntro.nextText, '总是在追逐什么');
    assert.equal(bedsideIntro.nextActive, 'false');

    await page.setViewportSize({ width: 440, height: 956 });
    await page.waitForSelector('.bedside-lyrics-viewport.is-portrait .bedside-lyric-row.is-active');
    const portraitIntro = await page.evaluate(() => {
        const active = document.querySelector('.bedside-lyrics-viewport.is-portrait .bedside-lyric-row.is-active');
        const next = document.querySelector('.bedside-lyrics-viewport.is-portrait .bedside-lyric-row[data-distance="1"]');
        return {
            activeText: active?.querySelector('.bedside-lyric-primary')?.textContent?.trim(),
            dotCount: active?.querySelectorAll('.bedside-intro-dot').length ?? 0,
            nextText: next?.querySelector('.bedside-lyric-primary')?.textContent?.trim()
        };
    });
    assert.equal(portraitIntro.activeText, '· · ·');
    assert.equal(portraitIntro.dotCount, 0, 'Portrait mode must keep · · · text instead of drawn circles');
    assert.equal(portraitIntro.nextText, '总是在追逐什么');

    // Wait for 00:13.50 to activate line 0 across Portrait, Bedside, and Desktop Normal modes
    await page.waitForFunction(() => {
        const active = document.querySelector('.bedside-lyrics-viewport.is-portrait .bedside-lyric-row.is-active .bedside-lyric-primary');
        return active?.textContent?.trim() === '总是在追逐什么';
    }, { timeout: 15000 });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForFunction(() => {
        const active = document.querySelector('.bedside-lyrics-viewport:not(.is-portrait) .bedside-lyric-row.is-active .bedside-lyric-primary');
        return active?.textContent?.trim() === '总是在追逐什么';
    }, { timeout: 5000 });

    await page.evaluate(() => {
        document.querySelector('button[title="退出壁纸模式"], button[aria-label="退出壁纸模式"]')?.click();
    });
    await page.waitForFunction(() => {
        const active = document.querySelector('.lyric-stage-row[data-active="true"]');
        return active?.textContent?.replace(/^>/, '').trim() === '总是在追逐什么';
    }, { timeout: 5000 });

    // Scenario B: Pure instrumental LRC without AMLL TTML -> treated as NO LYRIC (shows TRACK_DATA · NO LYRIC)
    activePayload = { lrc: INSTRUMENTAL_LRC, tlyric: '', yrc: '', ytlrc: '', ttml: '' };
    await page.goto(`${origin}/?room=bedside-demo`);
    await page.waitForFunction(() => {
        const title = document.querySelector('.track-readout .console-lyrics-head');
        return title?.innerText.includes('TRACK_DATA') && title.innerText.includes('NO LYRIC');
    }, null, { timeout: 10000 });
    assert.equal(await page.locator('.lyric-stage-row').count(), 0, 'Instrumental LRC must not render lyric rows in normal mode');

    await page.getByRole('button', { name: '打开菜单' }).click();
    await page.getByRole('button', { name: '进入壁纸模式' }).click();
    await page.waitForSelector('.bedside-stage');
    await page.waitForFunction(() => document.body.innerText.includes('TRACK_DATA · NO LYRIC'), { timeout: 10000 });
    assert.equal(await page.locator('.bedside-lyric-row').count(), 0, 'Instrumental LRC must not render lyric rows in bedside mode');

    await page.setViewportSize({ width: 440, height: 956 });
    await page.waitForFunction(() => document.body.innerText.includes('NO LYRIC'), { timeout: 5000 });
    assert.equal(await page.locator('.bedside-lyric-row').count(), 0, 'Instrumental LRC must not render lyric rows in portrait mode');

    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ Lyric intro & pure instrumental Playwright verification passed');
} finally {
    await browser?.close();
    await server.close();
}
