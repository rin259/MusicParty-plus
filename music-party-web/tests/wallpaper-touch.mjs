// Headless Playwright regression test for immersive/wallpaper touch & pointer edge handling:
// 1. Top-right touch tap opens only the top bar (priority + single-layer reveal, no menu/sidebar leak).
// 2. Dismissing an open top bar onto the volume slider blocks pre-click native range input (volume stays 50%),
//    while preserving the next independent tap or touch drag.
// 3. Fullscreen drawers ("在线成员" & "播放队列") suspend all 4 edge touch and mouse/pen hover triggers
//    while open, and resume once closed.
// 4. Bedside landscape dismiss onto volume slider & portrait single-panel exclusivity.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createMockRoomPlugin } from '../scripts/bedside-preview.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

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

    async function openImmersiveRoom({ viewport }) {
        const context = await browser.newContext({
            userAgent: ANDROID_UA,
            viewport,
            colorScheme: 'dark',
            hasTouch: true,
            isMobile: true
        });
        await context.route('https://fonts.googleapis.com/**', route => route.abort());
        await context.route('https://fonts.gstatic.com/**', route => route.abort());
        await context.addInitScript(() => {
            localStorage.setItem('mp_tutorial_done_v1', 'true');
            localStorage.setItem('mp_username', 'TouchTester');
            localStorage.setItem('mp_volume', '0.5');
        });

        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));

        await page.goto(`${origin}/?room=bedside-demo`);
        await page.waitForSelector('#tutorial-more', { timeout: 10000 });
        await page.getByRole('button', { name: '打开菜单' }).tap();
        await page.getByRole('button', { name: '进入壁纸模式' }).tap();
        await page.waitForSelector('.wallpaper-layout', { timeout: 10000 });
        await page.waitForTimeout(250);
        return { context, page, errors };
    }

    async function readEdgeState(page) {
        return page.evaluate(() => {
            const state = {};
            for (const edge of ['top', 'right', 'bottom', 'left']) {
                const el = document.querySelector(`[data-wallpaper-edge="${edge}"]`);
                state[edge] = Boolean(el && !el.classList.contains('wallpaper-edge-hidden'));
            }
            const menu = document.querySelector('#mobile-menu');
            state.menuOpen = Boolean(menu?.open);
            return state;
        });
    }

    async function dispatchHoverAllEdges(page, width, height) {
        await page.evaluate(({ w, h }) => {
            const layout = document.querySelector('.wallpaper-layout');
            const points = [
                [w - 8, 8],
                [w / 2, 8],
                [w - 8, h / 2],
                [8, h / 2],
                [w / 2, h - 8]
            ];
            for (const pointerType of ['mouse', 'pen']) {
                for (const [clientX, clientY] of points) {
                    const target = document.elementFromPoint(clientX, clientY) || layout;
                    target.dispatchEvent(new PointerEvent('pointermove', {
                        bubbles: true,
                        cancelable: true,
                        isPrimary: true,
                        pointerId: pointerType === 'mouse' ? 1 : 21,
                        pointerType,
                        buttons: 0,
                        pressure: 0,
                        clientX,
                        clientY
                    }));
                }
            }
        }, { w: width, h: height });
    }

    async function dispatchTouchDrag(cdp, startX, startY, endX, endY, steps = 5) {
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: Math.round(startX), y: Math.round(startY), id: 1 }]
        });
        for (let i = 1; i <= steps; i++) {
            const ratio = i / steps;
            const x = startX + (endX - startX) * ratio;
            const y = startY + (endY - startY) * ratio;
            await cdp.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: [{ x: Math.round(x), y: Math.round(y), id: 1 }]
            });
        }
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchEnd',
            touchPoints: []
        });
    }

    // 1. Portrait Android phone (390x844):
    //    - Top-right tap opens ONLY top bar
    //    - Dismissing top bar onto volume slider does NOT change volume (stays 50%)
    //    - 2nd tap and 2nd touch drag adjust volume cleanly
    //    - Dismissing top bar onto portrait cover does NOT trigger like
    //    - Opening "在线成员" / "播放队列" fullscreen drawers suspends all 4 edges (touch + mouse/pen hover) and resumes after close
    //    - Portrait single-panel exclusivity
    {
        const viewport = { width: 390, height: 844 };
        const { context, page, errors } = await openImmersiveRoom({ viewport });
        const cdp = await context.newCDPSession(page);

        await page.waitForSelector('.wallpaper-console-compact', { timeout: 10000 });
        await page.waitForSelector('[data-portrait-volume] input.mp-range', { timeout: 10000 });

        assert.deepEqual(await readEdgeState(page), {
            top: false, right: false, bottom: false, left: false, menuOpen: false
        }, 'All wallpaper edges must start hidden');

        // 1a. Top-right corner tap -> ONLY top bar opens
        await page.touchscreen.tap(382, 10);
        await page.waitForTimeout(80);
        assert.deepEqual(await readEdgeState(page), {
            top: true, right: false, bottom: false, left: false, menuOpen: false
        }, 'Top-right tap must open only top bar without right sidebar or menu');

        // Wait past mobile settle debounce
        await page.waitForTimeout(360);

        // 1b. Reviewer Scenario 1: Dismiss top bar by tapping portrait volume slider at 15%
        const volSlider = page.locator('[data-portrait-volume] input.mp-range');
        const volPercent = page.locator('[data-portrait-volume] span');
        assert.equal((await volPercent.textContent())?.trim(), '50%', 'Initial volume must be 50%');

        const sliderBox = await volSlider.boundingBox();
        assert.ok(sliderBox && sliderBox.width > 40, 'Volume slider must have measurable width');
        const x15 = sliderBox.x + sliderBox.width * 0.15;
        const x50 = sliderBox.x + sliderBox.width * 0.50;
        const x85 = sliderBox.x + sliderBox.width * 0.85;
        const sliderY = sliderBox.y + sliderBox.height / 2;

        // Tap 1 on slider -> dismisses top bar ONLY; volume must remain 50%
        await page.touchscreen.tap(x15, sliderY);
        await page.waitForTimeout(120);
        assert.equal((await readEdgeState(page)).top, false, 'Tap 1 on slider must dismiss top bar');
        assert.equal((await volPercent.textContent())?.trim(), '50%', 'Tap 1 dismissing top bar must NOT change volume');
        assert.equal(await volSlider.inputValue(), '0.5', 'Native range input value must remain 0.5 after dismiss tap');

        // Tap 2 on slider -> independent tap changes volume to ~15%
        await page.touchscreen.tap(x15, sliderY);
        await page.waitForTimeout(120);
        const volAfterTap2 = Number(await volSlider.inputValue());
        assert.ok(volAfterTap2 <= 0.25 && volAfterTap2 !== 0.5, `Tap 2 on slider must adjust volume near 15%, got ${volAfterTap2}`);

        // Re-open top bar, Tap 1 at 85% -> closes top bar without jumping volume; then Drag 2 -> adjusts volume to >= 75%
        await page.touchscreen.tap(195, 8);
        await page.waitForTimeout(360);
        assert.equal((await readEdgeState(page)).top, true, 'Top bar must reopen');
        await page.touchscreen.tap(x85, sliderY);
        await page.waitForTimeout(80);
        assert.equal((await readEdgeState(page)).top, false, 'Tap 1 at 85% must dismiss top bar');
        assert.equal(Number(await volSlider.inputValue()), volAfterTap2, 'Dismiss tap at 85% must not jump volume');

        await dispatchTouchDrag(cdp, x50, sliderY, x85, sliderY);
        await page.waitForTimeout(120);
        const volAfterDrag2 = Number(await volSlider.inputValue());
        assert.ok(volAfterDrag2 >= 0.72, `Independent touch drag after dismiss must move volume near 85%, got ${volAfterDrag2}`);

        // Dismiss top bar onto portrait cover #tutorial-like -> must not trigger like
        const coverBtn = page.locator('#tutorial-like');
        const initialLiked = await coverBtn.getAttribute('aria-pressed');
        const coverBox = await coverBtn.boundingBox();
        await page.touchscreen.tap(195, 8);
        await page.waitForTimeout(360);
        assert.equal((await readEdgeState(page)).top, true);
        await page.touchscreen.tap(coverBox.x + coverBox.width / 2, coverBox.y + coverBox.height / 2);
        await page.waitForTimeout(120);
        assert.equal((await readEdgeState(page)).top, false, 'Tap on cover must dismiss top bar');
        assert.equal(await coverBtn.getAttribute('aria-pressed'), initialLiked, 'Dismiss tap on cover must not trigger like');

        // 1c. Reviewer Scenario 2: Open "在线成员" fullscreen drawer from "更多"
        await page.touchscreen.tap(382, 10);
        await page.waitForTimeout(360);
        assert.equal((await readEdgeState(page)).top, true);
        await page.locator('#tutorial-more').tap();
        await page.waitForSelector('#mobile-menu[open]', { timeout: 5000 });
        await page.getByRole('button', { name: /在线成员/ }).tap();
        const closeUsersBtn = page.getByRole('button', { name: '关闭在线成员' });
        await closeUsersBtn.waitFor({ state: 'visible', timeout: 5000 });
        await page.waitForTimeout(150);

        assert.deepEqual(await readEdgeState(page), {
            top: false, right: false, bottom: false, left: false, menuOpen: false
        }, 'Opening "在线成员" drawer must hide all wallpaper edges');

        const closeUsersBox = await closeUsersBtn.boundingBox();
        const safeTopRightX = Math.max(240, closeUsersBox.x - 16);
        for (const [x, y, label] of [
            [safeTopRightX, 8, 'top-right'],
            [195, 8, 'top-center'],
            [384, 420, 'right'],
            [6, 420, 'left'],
            [195, 836, 'bottom']
        ]) {
            await page.touchscreen.tap(x, y);
            await page.waitForTimeout(60);
            assert.deepEqual(await readEdgeState(page), {
                top: false, right: false, bottom: false, left: false, menuOpen: false
            }, `Touch tap on ${label} edge must NOT wake any edge while "在线成员" drawer is open`);
        }

        await dispatchHoverAllEdges(page, viewport.width, viewport.height);
        await page.waitForTimeout(60);
        assert.deepEqual(await readEdgeState(page), {
            top: false, right: false, bottom: false, left: false, menuOpen: false
        }, 'Mouse/pen hover on all 4 edges must NOT wake any edge while "在线成员" drawer is open');

        // Close "在线成员" drawer (top-right close button) -> must close without waking top bar
        await closeUsersBtn.tap();
        await closeUsersBtn.waitFor({ state: 'detached', timeout: 5000 });
        await page.waitForTimeout(100);
        assert.equal((await readEdgeState(page)).top, false, 'Closing drawer at top-right must not wake top bar');

        // Resume after drawer closes
        await page.touchscreen.tap(195, 8);
        await page.waitForTimeout(80);
        assert.equal((await readEdgeState(page)).top, true, 'Top edge must resume after "在线成员" drawer closes');

        // Dismiss top bar
        await page.waitForTimeout(360);
        await page.touchscreen.tap(195, 420);
        await page.waitForTimeout(80);
        assert.equal((await readEdgeState(page)).top, false);

        // 1d. Fullscreen "播放队列" drawer from bottom bar (#tutorial-queue-bar) also suspends all 4 edges
        await page.touchscreen.tap(195, 836);
        await page.waitForTimeout(360);
        assert.equal((await readEdgeState(page)).bottom, true, 'Bottom edge tap must open bottom player bar');
        await page.locator('#tutorial-queue-bar').tap();
        const closeQueueBtn = page.getByRole('button', { name: '关闭播放队列' });
        await closeQueueBtn.waitFor({ state: 'visible', timeout: 5000 });
        await page.waitForTimeout(150);

        assert.deepEqual(await readEdgeState(page), {
            top: false, right: false, bottom: false, left: false, menuOpen: false
        }, 'Opening "播放队列" drawer must hide bottom bar and all edges');

        const closeQueueBox = await closeQueueBtn.boundingBox();
        const safeQueueTopRightX = Math.max(240, closeQueueBox.x - 16);
        for (const [x, y, label] of [
            [safeQueueTopRightX, 8, 'top-right'],
            [195, 8, 'top-center'],
            [384, 420, 'right'],
            [6, 420, 'left'],
            [195, 836, 'bottom']
        ]) {
            await page.touchscreen.tap(x, y);
            await page.waitForTimeout(60);
            assert.deepEqual(await readEdgeState(page), {
                top: false, right: false, bottom: false, left: false, menuOpen: false
            }, `Touch tap on ${label} edge must NOT wake any edge while "播放队列" drawer is open`);
        }
        await dispatchHoverAllEdges(page, viewport.width, viewport.height);
        await page.waitForTimeout(60);
        assert.deepEqual(await readEdgeState(page), {
            top: false, right: false, bottom: false, left: false, menuOpen: false
        }, 'Mouse/pen hover must NOT wake any edge while "播放队列" drawer is open');

        await closeQueueBtn.tap();
        await closeQueueBtn.waitFor({ state: 'detached', timeout: 5000 });
        await page.waitForTimeout(100);
        assert.equal((await readEdgeState(page)).top, false);

        // Resume check
        await page.touchscreen.tap(195, 8);
        await page.waitForTimeout(80);
        assert.equal((await readEdgeState(page)).top, true, 'Edges must resume after "播放队列" drawer closes');
        await page.waitForTimeout(360);
        await page.touchscreen.tap(195, 420);
        await page.waitForTimeout(80);

        // 1e. Portrait single-panel exclusivity: open right panel, tap top-left edge outside right panel -> right closes, top does NOT open
        await page.touchscreen.tap(384, 420);
        await page.waitForTimeout(360);
        assert.deepEqual(await readEdgeState(page), {
            top: false, right: true, bottom: false, left: false, menuOpen: false
        }, 'Right edge tap must open only right panel');
        await page.touchscreen.tap(40, 8);
        await page.waitForTimeout(80);
        assert.deepEqual(await readEdgeState(page), {
            top: false, right: false, bottom: false, left: false, menuOpen: false
        }, 'Tapping top edge while right panel is open in portrait must dismiss right panel without opening top');

        assert.deepEqual(errors, []);
        await context.close();
    }

    // 2. Tablet portrait (800x1200): "播放队列" drawer opened from "更多" menu suspends all 4 edges & resumes after close
    {
        const viewport = { width: 800, height: 1200 };
        const { context, page, errors } = await openImmersiveRoom({ viewport });

        await page.touchscreen.tap(790, 10);
        await page.waitForTimeout(360);
        assert.equal((await readEdgeState(page)).top, true);

        await page.locator('#tutorial-more').tap();
        await page.waitForSelector('#mobile-menu[open]', { timeout: 5000 });
        await page.getByRole('button', { name: /播放队列/ }).tap();
        const closeQueueBtn = page.getByRole('button', { name: '关闭播放队列' });
        await closeQueueBtn.waitFor({ state: 'visible', timeout: 5000 });
        await page.waitForTimeout(120);

        await page.touchscreen.tap(400, 8);
        await page.touchscreen.tap(792, 600);
        await page.touchscreen.tap(8, 600);
        await page.touchscreen.tap(400, 1192);
        await dispatchHoverAllEdges(page, viewport.width, viewport.height);
        await page.waitForTimeout(60);
        assert.deepEqual(await readEdgeState(page), {
            top: false, right: false, bottom: false, left: false, menuOpen: false
        }, 'Tablet "播放队列" drawer must suspend all 4 edge triggers');

        await closeQueueBtn.tap();
        await closeQueueBtn.waitFor({ state: 'detached', timeout: 5000 });
        await page.touchscreen.tap(400, 8);
        await page.waitForTimeout(80);
        assert.equal((await readEdgeState(page)).top, true, 'Tablet top edge must resume after queue drawer closes');

        assert.deepEqual(errors, []);
        await context.close();
    }

    // 3. Landscape Bedside (956x440): dismissing top bar onto Bedside volume slider does NOT change volume; 2nd tap does
    {
        const viewport = { width: 956, height: 440 };
        const { context, page, errors } = await openImmersiveRoom({ viewport });

        await page.waitForSelector('.bedside-stage', { timeout: 10000 });
        const bedsideSlider = page.locator('.bedside-controls input.mp-range');
        await bedsideSlider.waitFor({ state: 'visible', timeout: 10000 });
        assert.equal(await bedsideSlider.inputValue(), '0.5', 'Bedside initial volume must be 50%');

        await page.touchscreen.tap(478, 8);
        await page.waitForTimeout(360);
        assert.equal((await readEdgeState(page)).top, true, 'Landscape top edge tap must open top bar');

        const box = await bedsideSlider.boundingBox();
        const x20 = box.x + box.width * 0.20;
        const y = box.y + box.height / 2;

        // Tap 1 -> dismisses top bar ONLY, volume remains 0.5
        await page.touchscreen.tap(x20, y);
        await page.waitForTimeout(120);
        assert.equal((await readEdgeState(page)).top, false, 'Tap 1 on Bedside slider must dismiss top bar');
        assert.equal(await bedsideSlider.inputValue(), '0.5', 'Tap 1 dismissing top bar in landscape must NOT change volume');

        // Tap 2 -> adjusts volume
        await page.touchscreen.tap(x20, y);
        await page.waitForTimeout(120);
        const afterTap2 = Number(await bedsideSlider.inputValue());
        assert.ok(afterTap2 <= 0.3 && afterTap2 !== 0.5, `Tap 2 on Bedside slider must adjust volume near 20%, got ${afterTap2}`);

        assert.deepEqual(errors, []);
        await context.close();
    }

    console.log('✔ Wallpaper touch Playwright regression passed');
} finally {
    await browser?.close();
    await server.close();
}
