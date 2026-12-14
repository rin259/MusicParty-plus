import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { createMockRoomPlugin } from '../scripts/bedside-preview.mjs';

const server = await createServer({
  plugins: [createMockRoomPlugin()],
  server: { host: '127.0.0.1', port: 0, open: false, proxy: {} }
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  for (const width of [390, 1440, 320]) {
    const fallback = width === 320;
    const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: width < 768 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(disabled => {
      localStorage.mp_username = 'GlassTester';
      localStorage.mp_tutorial_done_v1 = 'true';
      window.contexts = new Set();
      window.draws = 0;
      const context = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (disabled && type === 'webgl2') return null;
        const result = context.call(this, type, ...args);
        if (type === 'webgl2' && result) window.contexts.add(result);
        return result;
      };
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (...args) {
        if (this.canvas.classList.contains('mp-lens')) window.draws++;
        return draw.apply(this, args);
      };
    }, fallback);
    await page.route('**/api/music/lyric/**', route => route.fulfill({ json: { lrc: '', tlyric: '', ttml: '' } }));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?room=bedside-demo`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.mp-glass-readout');
    const board = await page.locator('[data-stage-grid]').evaluate(el => {
      const grid = getComputedStyle(el);
      return { repeat: grid.backgroundRepeat, image: grid.backgroundImage, size: grid.backgroundSize,
        opacity: getComputedStyle(el.parentElement).opacity, fillsStage: el.offsetWidth === el.parentElement.clientWidth && el.offsetHeight === el.parentElement.clientHeight };
    });
    assert.equal(board.repeat, 'repeat');
    assert.equal(board.image.match(/linear-gradient\(/g)?.length, 2);
    assert.equal(board.size, width < 768 ? '32px 32px' : '40px 40px');
    assert.equal(board.opacity, width < 768 ? '0.4' : '1');
    assert.ok(board.fillsStage);
    if (!fallback) await page.waitForFunction(() => window.draws >= 2);
    const cards = page.locator('.mp-glass-readout');
    assert.equal(await cards.count(), width === 1440 ? 2 : 1);
    for (const card of await cards.all()) {
      await card.scrollIntoViewIfNeeded();
      if (!fallback) await card.locator('canvas.mp-card-lens').waitFor({ state: 'visible' });
      const state = await card.evaluate(el => {
        const c = el.querySelector('canvas.mp-card-lens');
        const style = getComputedStyle(el);
        const pixel = c.width && c.getContext('2d').getImageData(3, 3, 1, 1).data[3];
        return { pixel, blur: style.backdropFilter, background: style.backgroundColor };
      });
      assert.equal(state.blur, 'none');
      if (fallback) assert.match(state.background, /^rgb\(/);
      else assert.ok(state.pixel > 0, 'a real refracted edge must reach the card');
    }
    const volume = page.locator('input.mp-range[aria-label="音量"]:visible').first();
    const track = await volume.boundingBox();
    await page.mouse.move(track.x + track.width * .25, track.y + track.height / 2);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width * .7, track.y + track.height / 2, { steps: 4 });
    assert.ok(Math.abs(Number(await volume.inputValue()) - .7) < .05);
    if (!fallback) await page.waitForSelector('.volume-lens canvas', { state: 'visible', timeout: 4000 });
    await page.mouse.up();
    await page.waitForSelector('.volume-lens', { state: 'detached' });
    if (width === 1440) {
      const chat = await page.locator('#tutorial-chat').boundingBox();
      await page.mouse.move(chat.x + 20, chat.y + 20);
      await page.mouse.down();
      await page.mouse.move(820, 440, { steps: 5 });
      await page.waitForSelector('#tutorial-chat canvas', { state: 'visible', timeout: 4000 });
      await page.mouse.up();
      await page.waitForSelector('#tutorial-chat canvas', { state: 'detached' });
      assert.equal(await page.locator('#tutorial-chat').getAttribute('aria-expanded'), 'false');
    }
    const search = page.getByRole('button', { name: '添加歌曲', exact: true });
    await search.click();
    await page.waitForSelector('.search-sheet');
    assert.equal(await page.locator('.search-sheet canvas.mp-lens').count(), 0);
    assert.equal(await page.locator('canvas.mp-lens:not(.mp-glass-readout > *, #tutorial-pause > *, #tutorial-pause-mobile > *)').count(), 0);
    if (width === 1440) {
      const source = page.locator('button[data-src]').first();
      await source.click();
      await source.locator('canvas').waitFor({ state: 'visible', timeout: 2000 });
      await source.locator('canvas').waitFor({ state: 'detached' });
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('.search-sheet', { state: 'detached' });
    if (width === 1440) {
      await page.evaluate(async () => {
        const store = (await import('/src/stores/player.js')).usePlayerStore();
        const seed = store.queue[0];
        store.queue = Array.from({ length: 150 }, (_, i) => ({ ...seed, queueId: `item-${i}` }));
      });
      const rows = page.locator('#tutorial-queue .group.h-14');
      await rows.first().hover();
      assert.equal(await rows.count(), 150);
      assert.equal(await page.locator('#tutorial-queue canvas, canvas.mp-glint').count(), 0);
    }
    const rect = await page.getByRole('slider', { name: '播放进度' }).boundingBox();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.waitForSelector('.mp-seek-lens');
    if (!fallback) await page.waitForFunction(() => document.querySelector('.mp-seek-lens canvas')?.width > 0);
    const slider = page.getByRole('slider', { name: '播放进度' });
    const preview = await slider.getAttribute('aria-valuenow');
    await slider.dispatchEvent('pointermove', { pointerId: 77, isPrimary: false, clientX: rect.x });
    await slider.dispatchEvent('pointerup', { pointerId: 77, isPrimary: false, clientX: rect.x });
    assert.equal(await slider.getAttribute('aria-valuenow'), preview);
    await page.mouse.move(rect.x + rect.width * .8, rect.y + rect.height / 2);
    await page.mouse.move(rect.x + rect.width * .2, rect.y + rect.height / 2);
    assert.ok(Number(await slider.getAttribute('aria-valuenow')) < Number(preview));
    await page.mouse.up();
    await page.waitForSelector('.mp-seek-lens', { state: 'detached' });
    if (width === 1440) {
      await page.mouse.down();
      await page.waitForSelector('.mp-seek-lens');
      await page.evaluate(async () => {
        const player = (await import('/src/stores/player.js')).usePlayerStore();
        window.seeks = 0;
        player.seekTo = () => window.seeks++;
        player.nowPlaying = { ...player.nowPlaying, music: { ...player.nowPlaying.music, id: 'new-track' } };
      });
      await page.waitForSelector('.mp-seek-lens', { state: 'detached', timeout: 2000 });
      await page.mouse.up();
      assert.equal(await page.evaluate(() => window.seeks), 0);
    }
    await page.waitForTimeout(2200);
    const count = await page.evaluate(() => window.draws);
    await page.waitForTimeout(700);
    assert.equal(await page.evaluate(() => window.draws), count, 'glass must settle during playback');
    assert.equal(await page.evaluate(() => window.contexts.size), fallback ? 0 : 1);
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px: ${fallback ? 'CSS fallback' : 'shared WebGL2'}, idle draws 0`);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
