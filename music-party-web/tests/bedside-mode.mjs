// Headless Playwright verification for Mobile Landscape Immersive (Bedside) Mode.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createMockRoomPlugin } from '../scripts/bedside-preview.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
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

    async function openRoom({ userAgent, viewport, stubFullscreen = 'supported' }) {
        const context = await browser.newContext({ userAgent, viewport, colorScheme: 'dark' });
        await context.route('https://fonts.googleapis.com/**', route => route.abort());
        await context.route('https://fonts.gstatic.com/**', route => route.abort());
        await context.addInitScript((fsMode) => {
            localStorage.setItem('mp_tutorial_done_v1', 'true');
            localStorage.setItem('mp_username', 'Tester');
            window.__fsCalls = 0;
            if (fsMode === 'unsupported') {
                Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => false });
                Object.defineProperty(Element.prototype, 'requestFullscreen', { configurable: true, value: undefined });
                Object.defineProperty(Element.prototype, 'webkitRequestFullscreen', { configurable: true, value: undefined });
            } else if (fsMode === 'supported') {
                let fsEl = null;
                Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => true });
                Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsEl });
                Object.defineProperty(Element.prototype, 'requestFullscreen', {
                    configurable: true,
                    value: async function () {
                        window.__fsCalls++;
                        fsEl = this;
                        document.dispatchEvent(new Event('fullscreenchange'));
                    }
                });
                document.exitFullscreen = async () => {
                    fsEl = null;
                    document.dispatchEvent(new Event('fullscreenchange'));
                };
            }
        }, stubFullscreen);
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.goto(`${origin}/?room=bedside-demo`);
        await page.waitForSelector('#tutorial-like', { timeout: 10000 });
        return { context, page, errors };
    }

    // 1. Desktop UA landscape (1440x900) + wallpaper mode MUST activate Bedside Mode,
    //    and narrowing below 0.8 aspect ratio (500x900) exits Bedside Mode.
    {
        const { context, page, errors } = await openRoom({
            userAgent: DESKTOP_UA,
            viewport: { width: 1440, height: 900 }
        });
        await page.getByRole('button', { name: '打开菜单' }).click();
        await page.getByRole('button', { name: '进入壁纸模式' }).click();
        await page.waitForSelector('.bedside-stage');
        await page.waitForSelector('.bedside-lyric-row');
        await page.waitForTimeout(350);

        const deskChecks = await page.evaluate(() => {
            const stage = document.querySelector('.bedside-stage');
            const titleBox = stage.querySelector('.bedside-title-marquee');
            const addBtn = stage.querySelector('.bedside-add-btn');
            const artistBox = stage.querySelector('.bedside-artist-marquee');
            const reqBy = stage.querySelector('.bedside-req-by');
            const cover = stage.querySelector('.studio-cover');
            const titleRect = titleBox?.getBoundingClientRect();
            const addBtnRect = addBtn?.getBoundingClientRect();
            const artistRect = artistBox?.getBoundingClientRect();
            const reqByRect = reqBy?.getBoundingClientRect();
            const coverRect = cover?.getBoundingClientRect();
            const artistFontPx = artistBox ? parseFloat(getComputedStyle(artistBox.querySelector('.bedside-marquee-track')).fontSize) : 0;
            const reqByFontPx = reqBy ? parseFloat(getComputedStyle(reqBy).fontSize) : 0;
            const telemetryRect = document.querySelector('.bedside-telemetry')?.getBoundingClientRect();

            const originalReqText = reqBy?.textContent ?? '';
            if (reqBy) reqBy.textContent = 'REQ_BY K';
            const shortBtnW = addBtn?.getBoundingClientRect().width ?? 0;
            const shortTitleW = titleBox?.getBoundingClientRect().width ?? 0;
            if (reqBy) reqBy.textContent = 'REQ_BY VeryLongRequesterName_ExceedingButtonWidth_2026';
            const longBtnW = addBtn?.getBoundingClientRect().width ?? 0;
            const longTitleW = titleBox?.getBoundingClientRect().width ?? 0;
            const longReqW = reqBy?.getBoundingClientRect().width ?? 0;
            const longArtistW = artistBox?.getBoundingClientRect().width ?? 0;
            const coverW = coverRect?.width ?? 0;
            if (reqBy) reqBy.textContent = originalReqText;

            return {
                hasSpectralWord: Boolean(document.querySelector('.spectral-word')),
                canvasCount: stage.querySelectorAll('canvas').length,
                lyricRowCount: stage.querySelectorAll('.bedside-lyric-row').length,
                fsCalls: window.__fsCalls,
                hasFsBtn: Boolean(document.querySelector('.bedside-fullscreen-btn')),
                titleCenterY: titleRect ? titleRect.top + titleRect.height / 2 : 0,
                addBtnCenterY: addBtnRect ? addBtnRect.top + addBtnRect.height / 2 : 0,
                addBtnWidth: addBtnRect?.width ?? 0,
                addBtnHeight: addBtnRect?.height ?? 0,
                addBtnRight: addBtnRect?.right ?? 0,
                reqByRight: reqByRect?.right ?? 0,
                coverRight: coverRect?.right ?? 0,
                artistBottom: artistRect ? artistRect.bottom : 0,
                reqByBottom: reqByRect ? reqByRect.bottom : 0,
                artistFontPx,
                reqByFontPx,
                shortBtnW,
                shortTitleW,
                longBtnW,
                longTitleW,
                longReqW,
                longArtistW,
                coverW,
                telemetryHeight: telemetryRect?.height ?? 0
            };
        });
        assert.equal(deskChecks.hasSpectralWord, false, 'Desktop Bedside Mode must hide spectral wordmark');
        assert.equal(deskChecks.canvasCount, 2, 'Desktop Bedside Mode must mount both canvases');
        assert.ok(deskChecks.lyricRowCount > 0, 'Desktop Bedside Mode must render Bloom lyrics');
        assert.equal(deskChecks.fsCalls, 0, 'Entering Bedside Mode must not auto-request fullscreen');
        assert.equal(deskChecks.hasFsBtn, false, 'Desktop Bedside Mode must not show circular fullscreen button');
        assert.ok(Math.abs(deskChecks.titleCenterY - deskChecks.addBtnCenterY) <= 4, `Desktop title center (${deskChecks.titleCenterY}) must align with Add Song center (${deskChecks.addBtnCenterY})`);
        assert.ok(Math.abs(deskChecks.artistBottom - deskChecks.reqByBottom) <= 3, `Desktop artist bottom (${deskChecks.artistBottom}) must align with REQ_BY bottom (${deskChecks.reqByBottom})`);
        assert.ok(deskChecks.reqByFontPx > 0 && deskChecks.reqByFontPx < deskChecks.artistFontPx, `Desktop REQ_BY font (${deskChecks.reqByFontPx}px) must be smaller than artist font (${deskChecks.artistFontPx}px)`);
        assert.ok(Math.abs(deskChecks.addBtnWidth - 104) <= 2, `Desktop Add Song pill width (${deskChecks.addBtnWidth}) must stay ~104px`);
        assert.ok(Math.abs(deskChecks.addBtnHeight - 36) <= 2, `Desktop Add Song pill height (${deskChecks.addBtnHeight}) must stay ~36px`);
        assert.ok(Math.abs(deskChecks.addBtnRight - deskChecks.coverRight) <= 1.5, `Desktop Add Song right (${deskChecks.addBtnRight}) must align with cover right (${deskChecks.coverRight})`);
        assert.ok(Math.abs(deskChecks.reqByRight - deskChecks.coverRight) <= 1.5, `Desktop REQ_BY right (${deskChecks.reqByRight}) must align with cover right (${deskChecks.coverRight})`);
        assert.ok(Math.abs(deskChecks.longBtnW - deskChecks.shortBtnW) <= 0.5 && Math.abs(deskChecks.longBtnW - 104) <= 2, `Desktop Add Song width must not follow REQ_BY (${deskChecks.shortBtnW} vs ${deskChecks.longBtnW})`);
        assert.ok(Math.abs(deskChecks.longTitleW - deskChecks.shortTitleW) <= 0.5, `Desktop title marquee width must not follow REQ_BY (${deskChecks.shortTitleW} vs ${deskChecks.longTitleW})`);
        assert.ok(deskChecks.longReqW <= Math.min(176, deskChecks.coverW * 0.48) + 1.5, `Desktop long REQ_BY (${deskChecks.longReqW}) must truncate within cap`);
        assert.ok(deskChecks.longArtistW >= deskChecks.coverW * 0.44, `Desktop artist marquee (${deskChecks.longArtistW}) must retain room against long REQ_BY`);
        assert.ok(deskChecks.telemetryHeight > 0 && deskChecks.telemetryHeight <= 900 / 3 + 1, `Desktop telemetry height (${deskChecks.telemetryHeight}) must be <= 1/3 viewport height`);

        // Narrow desktop window below 0.8 aspect ratio (500x900 = 0.556) -> portrait UI (no Bedside, no legacy desktop wallpaper)
        await page.setViewportSize({ width: 500, height: 900 });
        await page.waitForTimeout(250);
        assert.equal(await page.locator('.bedside-stage').count(), 0, 'Narrow desktop portrait (< 0.8) must exit Bedside Mode');
        assert.equal(await page.locator('.wallpaper-console-compact').count(), 1, 'Narrow desktop portrait (< 0.8) must use portrait immersive UI');
        assert.equal(await page.locator('.mobile-cover').count(), 1, 'Narrow desktop portrait (< 0.8) must render portrait cover');
        assert.equal(await page.locator('.bedside-lyrics-viewport.is-portrait').count(), 1, 'Narrow desktop portrait (< 0.8) must render portrait lyrics');
        assert.equal(await page.locator('.wallpaper-track').count(), 0, 'Legacy desktop wallpaper track must not render');
        assert.equal(await page.locator('.spectral-word').count(), 0, 'Desktop stage spectral wordmark must not render in portrait immersive UI');

        // Wide portrait viewport (800x1280, width >= 768, ratio 0.625 < 0.8) -> still portrait UI, never legacy desktop wallpaper
        await page.setViewportSize({ width: 800, height: 1280 });
        await page.waitForTimeout(250);
        assert.equal(await page.locator('.bedside-stage').count(), 0, 'Wide portrait (< 0.8) must not enter Bedside Mode');
        assert.equal(await page.locator('.wallpaper-console-compact').count(), 1, 'Wide portrait (< 0.8) must use portrait immersive UI');
        assert.equal(await page.locator('.mobile-cover').count(), 1, 'Wide portrait (< 0.8) must render portrait cover');
        assert.equal(await page.locator('.bedside-lyrics-viewport.is-portrait').count(), 1, 'Wide portrait (< 0.8) must render portrait lyrics');
        assert.equal(await page.locator('.wallpaper-track').count(), 0, 'Wide portrait (< 0.8) must not render legacy desktop wallpaper track');
        assert.equal(await page.locator('.spectral-word').count(), 0, 'Wide portrait (< 0.8) must not render desktop stage spectral wordmark');
        const widePortraitTelemetryPos = await page.evaluate(() => {
            const el = document.querySelector('.console-telemetry');
            return el ? getComputedStyle(el).position : '';
        });
        assert.equal(widePortraitTelemetryPos, 'relative', 'Wide portrait (< 0.8) telemetry must use compact relative layout');

        // Exact 0.8 boundary (800x1000) -> enters Bedside Mode
        await page.setViewportSize({ width: 800, height: 1000 });
        await page.waitForSelector('.bedside-stage');
        assert.equal(await page.locator('.bedside-stage').count(), 1, 'Exact 0.8 boundary (800x1000) must enter Bedside Mode');
        assert.equal(await page.locator('.wallpaper-console-compact').count(), 0, 'Exact 0.8 boundary (800x1000) must exit portrait immersive UI');
        assert.deepEqual(errors, []);
        await context.close();
    }

    // 2. Mobile UA portrait + wallpaper mode: stays portrait (no Bedside Mode, no fullscreen),
    //    then rotating to landscape enters Bedside Mode with circular fullscreen button,
    //    and exiting fullscreen stays in Bedside Mode (decoupled).
    {
        const { context, page, errors } = await openRoom({
            userAgent: ANDROID_UA,
            viewport: { width: 440, height: 956 }
        });
        await page.getByRole('button', { name: '打开菜单' }).click();
        await page.getByRole('button', { name: '进入壁纸模式' }).click();
        await page.waitForTimeout(200);
        assert.equal(await page.locator('.bedside-stage').count(), 0, 'Portrait must not enter Bedside Mode');
        assert.equal(await page.locator('.wallpaper-console-compact').count(), 1, 'Portrait must use portrait immersive UI');
        assert.equal(await page.locator('.wallpaper-track').count(), 0, 'Legacy desktop wallpaper track must not render');
        assert.equal(await page.evaluate(() => window.__fsCalls), 0, 'Portrait entry must not request fullscreen');

        // Rotate phone to landscape
        await page.setViewportSize({ width: 956, height: 440 });
        await page.waitForSelector('.bedside-stage');
        await page.waitForSelector('.bedside-lyric-row');
        await page.waitForTimeout(350);

        const checks = await page.evaluate(() => {
            const stage = document.querySelector('.bedside-stage');
            const spectralWord = document.querySelector('.spectral-word');
            const canvases = stage.querySelectorAll('canvas');
            const cover = stage.querySelector('.studio-cover');
            const badge = cover?.textContent?.includes('PLAYING');
            const pauseBtn = stage.querySelector('.bedside-pause-btn');
            const pauseBg = pauseBtn ? getComputedStyle(pauseBtn).backgroundColor : '';
            const range = stage.querySelector('input.mp-range');
            const lyricPane = stage.querySelector('.bedside-lyric-pane');
            const lyricZ = Number(getComputedStyle(lyricPane).zIndex) || 0;
            const dock = document.querySelector('.bedside-bottom-right-dock');
            const dockZ = Number(getComputedStyle(dock).zIndex) || 0;
            const telemetryCard = document.querySelector('.bedside-telemetry');
            const telemetryRect = telemetryCard?.getBoundingClientRect();
            const glass = document.querySelector('.bedside-telemetry-glass');
            const backdrop = glass && getComputedStyle(glass).backdropFilter;
            const fsBtn = document.querySelector('.bedside-fullscreen-btn');
            const titleBox = stage.querySelector('.bedside-title-marquee');
            const artistBox = stage.querySelector('.bedside-artist-marquee');
            const addBtn = stage.querySelector('.bedside-add-btn');
            const reqBy = stage.querySelector('.bedside-req-by');
            const titleRect = titleBox?.getBoundingClientRect();
            const addBtnRect = addBtn?.getBoundingClientRect();
            const artistRect = artistBox?.getBoundingClientRect();
            const reqByRect = reqBy?.getBoundingClientRect();
            const coverRect = cover?.getBoundingClientRect();
            const artistFontPx = artistBox ? parseFloat(getComputedStyle(artistBox.querySelector('.bedside-marquee-track')).fontSize) : 0;
            const reqByFontPx = reqBy ? parseFloat(getComputedStyle(reqBy).fontSize) : 0;

            const originalReqText = reqBy?.textContent ?? '';
            if (reqBy) reqBy.textContent = 'REQ_BY K';
            const shortBtnW = addBtn?.getBoundingClientRect().width ?? 0;
            const shortTitleW = titleBox?.getBoundingClientRect().width ?? 0;
            if (reqBy) reqBy.textContent = 'REQ_BY VeryLongRequesterName_ExceedingButtonWidth_2026';
            const longBtnW = addBtn?.getBoundingClientRect().width ?? 0;
            const longTitleW = titleBox?.getBoundingClientRect().width ?? 0;
            const longReqW = reqBy?.getBoundingClientRect().width ?? 0;
            const longArtistW = artistBox?.getBoundingClientRect().width ?? 0;
            const coverW = coverRect?.width ?? 0;
            if (reqBy) reqBy.textContent = originalReqText;

            const rows = [...stage.querySelectorAll('.bedside-lyric-row')].map(el => ({
                active: el.dataset.active === 'true',
                distance: Number(el.dataset.distance),
                transform: el.style.transform,
                filter: el.style.filter,
                opacity: Number(el.style.opacity)
            }));
            return {
                hasSpectralWord: Boolean(spectralWord),
                canvasCount: canvases.length,
                hasChamfer: cover?.classList.contains('chamfer-br'),
                badge,
                pauseBg,
                hasRange: Boolean(range),
                lyricZ,
                dockZ,
                telemetryHeight: telemetryRect?.height ?? 0,
                backdrop,
                hasLens: !!glass?.querySelector('canvas.mp-card-lens'),
                hasFsBtn: Boolean(fsBtn),
                titleCenterY: titleRect ? titleRect.top + titleRect.height / 2 : 0,
                addBtnCenterY: addBtnRect ? addBtnRect.top + addBtnRect.height / 2 : 0,
                addBtnWidth: addBtnRect?.width ?? 0,
                addBtnHeight: addBtnRect?.height ?? 0,
                addBtnRight: addBtnRect?.right ?? 0,
                reqByRight: reqByRect?.right ?? 0,
                coverRight: coverRect?.right ?? 0,
                artistBottom: artistRect ? artistRect.bottom : 0,
                reqByBottom: reqByRect ? reqByRect.bottom : 0,
                artistFontPx,
                reqByFontPx,
                shortBtnW,
                shortTitleW,
                longBtnW,
                longTitleW,
                longReqW,
                longArtistW,
                coverW,
                titleOverflow: titleBox?.dataset.overflow === 'true',
                artistOverflow: artistBox?.dataset.overflow === 'true',
                titleMask: titleBox ? (titleBox.style.maskImage || titleBox.style.webkitMaskImage) : '',
                artistMask: artistBox ? (artistBox.style.maskImage || artistBox.style.webkitMaskImage) : '',
                rows
            };
        });

        assert.equal(checks.hasSpectralWord, false, 'MUSIC PARTY wordmark must be hidden in Bedside Mode');
        assert.equal(checks.canvasCount, 2, 'PointLights + AudioVisualizer canvases must both mount');
        assert.equal(checks.hasChamfer, true, 'StudioCover chamfer-br must be reused');
        assert.equal(checks.badge, true, 'PLAYING badge must be reused');
        assert.equal(checks.pauseBg, 'rgba(0, 0, 0, 0)', 'Play/Pause button must have no background box');
        assert.equal(checks.hasRange, true, 'Volume slider must be reused');
        assert.ok(checks.dockZ > checks.lyricZ, `Telemetry z-index (${checks.dockZ}) must be above lyrics (${checks.lyricZ})`);
        assert.ok(checks.telemetryHeight > 0 && checks.telemetryHeight <= 440 / 3 + 1, `Telemetry height (${checks.telemetryHeight}) must be <= 1/3 viewport height`);
        assert.equal(checks.backdrop, 'none');
        assert.ok(checks.hasLens, 'Telemetry uses the shared refraction layer');
        assert.equal(checks.hasFsBtn, true, 'Circular fullscreen button must appear when not fullscreen');
        assert.ok(Math.abs(checks.titleCenterY - checks.addBtnCenterY) <= 4, `Title center (${checks.titleCenterY}) must align with Add Song button center (${checks.addBtnCenterY})`);
        assert.ok(Math.abs(checks.artistBottom - checks.reqByBottom) <= 3, `Artist bottom (${checks.artistBottom}) must align with REQ_BY bottom (${checks.reqByBottom})`);
        assert.ok(checks.reqByFontPx > 0 && checks.reqByFontPx < checks.artistFontPx, `REQ_BY font (${checks.reqByFontPx}px) must be smaller than artist font (${checks.artistFontPx}px)`);
        assert.ok(Math.abs(checks.addBtnWidth - 104) <= 2, `Mobile Add Song pill width (${checks.addBtnWidth}) must stay ~104px`);
        assert.ok(Math.abs(checks.addBtnHeight - 36) <= 2, `Mobile Add Song pill height (${checks.addBtnHeight}) must stay ~36px`);
        assert.ok(Math.abs(checks.addBtnRight - checks.coverRight) <= 1.5, `Mobile Add Song right (${checks.addBtnRight}) must align with cover right (${checks.coverRight})`);
        assert.ok(Math.abs(checks.reqByRight - checks.coverRight) <= 1.5, `Mobile REQ_BY right (${checks.reqByRight}) must align with cover right (${checks.coverRight})`);
        assert.ok(Math.abs(checks.longBtnW - checks.shortBtnW) <= 0.5 && Math.abs(checks.longBtnW - 104) <= 2, `Mobile Add Song width must not follow REQ_BY (${checks.shortBtnW} vs ${checks.longBtnW})`);
        assert.ok(Math.abs(checks.longTitleW - checks.shortTitleW) <= 0.5, `Mobile title marquee width must not follow REQ_BY (${checks.shortTitleW} vs ${checks.longTitleW})`);
        assert.ok(checks.longReqW <= Math.min(176, checks.coverW * 0.48) + 1.5, `Mobile long REQ_BY (${checks.longReqW}) must truncate within cap`);
        assert.ok(checks.longArtistW >= checks.coverW * 0.44, `Mobile artist marquee (${checks.longArtistW}) must retain room against long REQ_BY`);
        assert.equal(checks.titleOverflow, true, 'Long filename title must trigger marquee overflow');
        assert.equal(checks.artistOverflow, true, 'Multi-artist string must trigger marquee overflow');
        assert.match(checks.titleMask, /linear-gradient/, 'Overflowing title must have edge fade mask');
        assert.match(checks.artistMask, /linear-gradient/, 'Overflowing artists must have edge fade mask');

        // Wait past initial dwell (1500ms) and verify ping-pong marquee actually scrolls
        await page.waitForTimeout(1900);
        const marqueeMotion = await page.evaluate(() => ({
            titleTransform: document.querySelector('.bedside-title-marquee .bedside-marquee-track')?.style.transform || '',
            artistTransform: document.querySelector('.bedside-artist-marquee .bedside-marquee-track')?.style.transform || ''
        }));
        assert.match(marqueeMotion.titleTransform, /translate3d\(-[0-9.]+px/, `Title marquee must scroll: ${marqueeMotion.titleTransform}`);
        assert.match(marqueeMotion.artistTransform, /translate3d\(-[0-9.]+px/, `Artist marquee must scroll: ${marqueeMotion.artistTransform}`);

        // 作用中行的模糊会随前奏圆点/切换过渡短暂出现（bloom 起点带一点模糊），
        // 抓一瞬太脆；等它稳定下来再断言「锐利」。
        const activeRow = await page.evaluate(async () => {
            const read = () => [...document.querySelectorAll('.bedside-lyric-row')].find(el => el.dataset.active === 'true');
            const row = read();
            if (!row) return null;
            for (let i = 0; i < 40; i++) {
                if (getComputedStyle(row).filter === 'none') break;
                await new Promise(r => setTimeout(r, 50));
            }
            return { filter: getComputedStyle(row).filter, opacity: Number(getComputedStyle(row).opacity) };
        });
        const aboveRow = checks.rows.find(r => r.distance < -1);
        const belowRow = checks.rows.find(r => r.distance > 1);
        assert.ok(activeRow, 'Must have an active lyric row');
        assert.equal(activeRow.filter, 'none', 'Active lyric must be sharp');
        assert.ok(activeRow.opacity > 0.95, 'Active lyric must be full opacity');
        assert.ok(aboveRow && /translate3d\(-[0-9.]+px/.test(aboveRow.transform), `Above lyric must curve left: ${aboveRow?.transform}`);
        assert.ok(belowRow && /translate3d\(-[0-9.]+px/.test(belowRow.transform), `Below lyric must curve left: ${belowRow?.transform}`);
        assert.ok(aboveRow.filter.includes('blur(') && belowRow.filter.includes('blur('), 'Distant lyrics must blur');

        // Tap circular fullscreen button -> enters fullscreen and button hides
        await page.locator('.bedside-fullscreen-btn').click();
        await page.waitForTimeout(100);
        assert.equal(await page.evaluate(() => window.__fsCalls), 1);
        assert.equal(await page.locator('.bedside-fullscreen-btn').count(), 0, 'Fullscreen button must hide once fullscreen');

        // Exit fullscreen externally -> decoupled: stays in Bedside Mode and fullscreen button reappears
        await page.evaluate(() => document.exitFullscreen());
        await page.waitForTimeout(100);
        assert.equal(await page.locator('.bedside-stage').count(), 1, 'Exiting fullscreen must stay in Bedside Mode');
        assert.equal(await page.locator('.bedside-fullscreen-btn').count(), 1, 'Fullscreen button must reappear after exiting fullscreen');

        // Click cover -> triggers like burst; click Add Song -> opens search modal
        await page.locator('.bedside-stage .studio-cover').click();
        await page.waitForTimeout(100);
        await page.getByRole('button', { name: '添加歌曲' }).click();
        await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
        await page.keyboard.press('Escape');

        assert.deepEqual(errors, []);
        await context.close();
    }

    // 3. Unfolded foldable portrait (680x800, ratio 0.85 >= 0.8) activates Bedside Mode.
    {
        const { context, page, errors } = await openRoom({
            userAgent: ANDROID_UA,
            viewport: { width: 680, height: 800 }
        });
        await page.getByRole('button', { name: '打开菜单' }).click();
        await page.getByRole('button', { name: '进入壁纸模式' }).click();
        await page.waitForSelector('.bedside-stage');
        assert.equal(await page.locator('.bedside-stage').count(), 1, 'Unfolded foldable (ratio 0.85) must enter Bedside Mode');
        assert.equal(await page.evaluate(() => window.__fsCalls), 0, 'Mobile Bedside entry must not auto-request fullscreen');
        assert.equal(await page.locator('.bedside-fullscreen-btn').count(), 1, 'Mobile Bedside Mode keeps circular fullscreen button');
        assert.deepEqual(errors, []);
        await context.close();
    }

    // 4. iPhone Safari (Fullscreen API unsupported) -> circular fullscreen button must NOT appear.
    {
        const { context, page, errors } = await openRoom({
            userAgent: IPHONE_UA,
            viewport: { width: 852, height: 393 },
            stubFullscreen: 'unsupported'
        });
        await page.getByRole('button', { name: '打开菜单' }).click();
        await page.getByRole('button', { name: '进入壁纸模式' }).click();
        await page.waitForSelector('.bedside-stage');
        await page.waitForTimeout(200);
        assert.equal(await page.locator('.bedside-fullscreen-btn').count(), 0, 'iPhone Safari must not show fullscreen button');
        assert.deepEqual(errors, []);
        await context.close();
    }

    console.log('✔ Bedside Mode Playwright verification passed');
} finally {
    await browser?.close();
    await server.close();
}
