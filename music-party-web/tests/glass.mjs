import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { createMockRoomPlugin } from '../scripts/bedside-preview.mjs';

// Probe the browser's actual composited output, including content unknown to the renderer.
async function checkBackdrop(card) {
  await card.evaluate(async el => {
    for (let node = el; node; node = node.parentElement) {
      await Promise.all(node.getAnimations().filter(animation =>
        ['mp-panel-in', 'stage-restore', 'stage-expand'].includes(animation.animationName)
      ).map(animation => animation.finished));
    }
  });
  await card.evaluate(el => {
    const stripe = document.createElement('div');
    stripe.style.cssText = `position:absolute;pointer-events:none;left:${el.offsetLeft}px;top:${el.offsetTop}px;width:${el.offsetWidth}px;height:${el.offsetHeight}px;background:repeating-linear-gradient(90deg,red 0 5px,blue 5px 10px)`;
    el.before(stripe);
    el.style.setProperty('--glass-face', '.4');
  });
  const capture = async () => {
    await card.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    return (await card.screenshot()).toString('base64');
  };
  const start = await capture();
  await card.evaluate(el => { el.previousSibling.style.backgroundPosition = '5px'; });
  const moved = await capture();
  const interactive = await card.evaluate(el => !el.classList.contains('chamfer-tl'));
  if (interactive) {
    await card.evaluate(el => {
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new PointerEvent('pointerdown', { isPrimary:true, buttons:1, clientX:r.left+60, clientY:r.top+r.height/2 }));
      el.style.setProperty('--contact-light', '0'); // measure refraction independently of highlights
    });
  }
  const pressed = interactive ? await capture() : moved;
  if (interactive) await card.dispatchEvent('pointercancel');
  const bend = await card.evaluate(el => {
    const bend = el.style.getPropertyValue('--mp-bend');
    el.style.setProperty('--mp-bend', 'none');
    return bend;
  });
  const flat = await capture();
  const differences = await card.evaluate(async (el, { bend, frames }) => {
    el.previousSibling.remove();
    el.style.removeProperty('--glass-face');
    el.style.setProperty('--mp-bend', bend);
    const [a,b,c,d] = await Promise.all(frames.map(async frame => {
      const img = new Image();
      img.src = `data:image/png;base64,${frame}`;
      await img.decode();
      const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d');
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, img.width, img.height);
    }));
    const delta = (first, second, x) => {
      let sum = 0;
      for (let y = 14; y < a.height - 14; y++) {
        const i = (a.width * y + x) * 4;
        sum += Math.abs(first.data[i] - second.data[i]);
      }
      return sum / (a.height - 28);
    };
    // Fractional card widths can land a single sample on the same stripe.
    const rim = [0,1,2,3,4].reduce((sum,x) => sum + delta(b,c,x), 0) / 5;
    const local = [40,41,42,43,44].reduce((sum,x) => sum + delta(b,d,x), 0) / 5;
    return [delta(a,b,18), delta(b,c,18), rim, local, delta(b,d,150)];
  }, { bend, frames: [start,moved,flat,pressed] });
  if (interactive) assert.ok(differences[3] > 15 && differences[4] < 10, `local contact, stable far field: ${differences}`);
  assert.ok(differences[0] > 50 && differences[1] < 10 && differences[2] > 30, `live centre, stable centre, bent edge: ${differences}`);
}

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
      if (width === 1440) await checkBackdrop(card);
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
      await page.mouse.move(chat.x + 20, chat.y + 20);
      await page.mouse.up();
      await page.waitForSelector('#tutorial-chat canvas', { state: 'detached' });
      assert.equal(await page.locator('#tutorial-chat').getAttribute('aria-expanded'), 'false');
      const levels = await page.evaluate(async () => {
        const data = new Uint8Array(1024).fill(110);
        data.fill(185,0,13); data.fill(150,13,107);
        data[4] = 253; data[65] = 222; data[300] = 197;
        const { AudioTelemetry } = await import('/src/logic/AudioTelemetry.js');
        const meter = new AudioTelemetry();
        const root = document.querySelector('[data-band]').parentElement.cloneNode(true);
        meter.attach(root);
        meter.setSpectrum({data,sampleRate:48000,fftSize:2048});
        const start = meter.lastSpectrumAt;
        meter.render(start + 100);
        const levels = Array.from(root.querySelectorAll('[data-band]'), row => {
          const value = selector => Number(row.querySelector(selector).style.transform.match(/[\d.]+/)[0]);
          return [value('.telem-bar'),value('.telem-trail'),value('.telem-peak') / 100];
        });
        meter.render(start + 4000);
        return { levels, released: Array.from(root.querySelectorAll('.telem-peak'), e => e.style.opacity) };
      });
      const bands = levels.levels;
      assert.equal(bands.length, 3);
      assert.ok(bands.every(([fill,trail,peak]) => fill > 0 && fill < trail && Math.abs(trail - peak) < .002), JSON.stringify(bands));
      assert.ok(bands[0][2] > bands[1][2] && bands[1][2] > bands[2][2]);
      assert.deepEqual(levels.released, ['0','0','0']);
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
