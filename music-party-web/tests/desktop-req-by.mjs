// Headless Playwright verification for normal desktop REQ_BY layout & marquee overflow.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createMockRoomPlugin } from '../scripts/bedside-preview.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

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

    async function verifyViewport(viewport) {
        const context = await browser.newContext({
            userAgent: DESKTOP_UA,
            viewport,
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
        await page.waitForSelector('.desktop-req-by', { timeout: 10000 });
        await page.waitForTimeout(250);

        const readLayout = () => page.evaluate(() => {
            const reqBy = document.querySelector('.desktop-req-by');
            const marquee = document.querySelector('.desktop-req-by-marquee');
            const track = marquee?.querySelector('.bedside-marquee-track');
            const cover = document.querySelector('.studio-cover');
            const reqByRect = reqBy?.getBoundingClientRect();
            const coverRect = cover?.getBoundingClientRect();
            return {
                reqByRect: reqByRect ? {
                    left: reqByRect.left,
                    right: reqByRect.right,
                    top: reqByRect.top,
                    bottom: reqByRect.bottom,
                    width: reqByRect.width,
                    height: reqByRect.height
                } : null,
                coverRect: coverRect ? {
                    left: coverRect.left,
                    right: coverRect.right,
                    top: coverRect.top,
                    bottom: coverRect.bottom,
                    width: coverRect.width,
                    height: coverRect.height
                } : null,
                overflow: marquee?.dataset.overflow || '',
                mask: marquee ? (marquee.style.maskImage || marquee.style.webkitMaskImage || '') : '',
                transform: track?.style.transform || '',
                text: track?.textContent?.trim() || ''
            };
        });

        // 1. Short requester ('when')
        const shortState = await readLayout();
        assert.ok(shortState.reqByRect && shortState.coverRect, 'REQ_BY and cover must exist');
        assert.ok(shortState.reqByRect.bottom <= shortState.coverRect.top - 2, `Short REQ_BY bottom (${shortState.reqByRect.bottom}) must stay above cover top (${shortState.coverRect.top})`);
        assert.ok(shortState.reqByRect.height <= 22, `Short REQ_BY must stay single-line (height ${shortState.reqByRect.height})`);
        assert.ok(Math.abs(shortState.reqByRect.right - shortState.coverRect.right) <= 1.5, `Short REQ_BY right (${shortState.reqByRect.right}) must align with cover right (${shortState.coverRect.right})`);
        assert.ok(shortState.reqByRect.width < shortState.coverRect.width * 0.7, `Short REQ_BY width (${shortState.reqByRect.width}) must remain compact (< 70% of cover ${shortState.coverRect.width})`);
        assert.equal(shortState.overflow, 'false', 'Short requester must not overflow');
        assert.ok(!shortState.mask || shortState.mask === 'none', `Short requester must not apply fade mask, got ${shortState.mask}`);

        // 2. Ultra-long requester
        await page.evaluate(() => {
            const app = document.querySelector('#app').__vue_app__;
            const player = app.config.globalProperties.$pinia._s.get('player');
            player.nowPlaying = {
                ...player.nowPlaying,
                enqueuedById: 'u-long',
                enqueuedByName: '深夜观测站头号点歌员_UltraLongRequesterName2026'
            };
        });
        await page.waitForTimeout(200);

        const longState = await readLayout();
        assert.ok(longState.reqByRect.height <= 22, `Long REQ_BY must stay single-line (height ${longState.reqByRect.height})`);
        assert.ok(longState.reqByRect.bottom <= longState.coverRect.top - 2, `Long REQ_BY bottom (${longState.reqByRect.bottom}) must stay above cover top (${longState.coverRect.top})`);
        assert.ok(longState.reqByRect.left >= longState.coverRect.left - 1.5, `Long REQ_BY left (${longState.reqByRect.left}) must stay inside cover left (${longState.coverRect.left})`);
        assert.ok(longState.reqByRect.right <= longState.coverRect.right + 1.5, `Long REQ_BY right (${longState.reqByRect.right}) must stay inside cover right (${longState.coverRect.right})`);
        assert.ok(longState.reqByRect.width <= longState.coverRect.width + 1.5, `Long REQ_BY width (${longState.reqByRect.width}) must stay within cover width (${longState.coverRect.width})`);
        assert.equal(longState.overflow, 'true', 'Ultra-long requester must trigger marquee overflow');
        assert.match(longState.mask, /linear-gradient/, 'Overflowing requester must apply edge fade mask');

        // Wait past initial dwell (1500ms) to verify marquee scroll motion
        await page.waitForTimeout(1900);
        const scrolled = await readLayout();
        assert.match(scrolled.transform, /translate3d\(-[0-9.]+px/, `Long REQ_BY marquee must scroll horizontally, got ${scrolled.transform}`);

        // 3. Back to short requester ('K')
        await page.evaluate(() => {
            const app = document.querySelector('#app').__vue_app__;
            const player = app.config.globalProperties.$pinia._s.get('player');
            player.nowPlaying = {
                ...player.nowPlaying,
                enqueuedById: 'u-k',
                enqueuedByName: 'K'
            };
        });
        await page.waitForTimeout(200);

        const resetState = await readLayout();
        assert.equal(resetState.overflow, 'false', 'Switching back to short requester must clear marquee overflow');
        assert.ok(resetState.transform === '' || resetState.transform === 'translate3d(0, 0, 0)' || resetState.transform === 'translate3d(0px, 0px, 0px)', `Marquee transform must reset, got ${resetState.transform}`);
        assert.ok(resetState.reqByRect.width < resetState.coverRect.width * 0.7, `Reset REQ_BY width (${resetState.reqByRect.width}) must shrink back compactly`);
        assert.ok(Math.abs(resetState.reqByRect.right - resetState.coverRect.right) <= 1.5, `Reset REQ_BY right (${resetState.reqByRect.right}) must align with cover right (${resetState.coverRect.right})`);

        assert.deepEqual(errors, []);
        await context.close();
    }

    await verifyViewport({ width: 1440, height: 900 });
    await verifyViewport({ width: 1024, height: 700 });

    console.log('✔ Desktop normal REQ_BY Playwright verification passed');
} finally {
    await browser?.close();
    await server.close();
}
