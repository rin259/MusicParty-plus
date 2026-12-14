import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { createMockRoomPlugin } from '../scripts/bedside-preview.mjs';

const server = await createServer({ plugins: [createMockRoomPlugin()], server: { host: '127.0.0.1', port: 0, proxy: {} } });
await server.listen();
const browser = await chromium.launch({ args: ['--no-sandbox'] });
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    page.setDefaultTimeout(8000);
    await page.addInitScript(() => {
      localStorage.mp_username = 'CoverTester';
      localStorage.mp_tutorial_done_v1 = 'true';
      window.errorFrames = 0;
      new MutationObserver(() => {
        if (document.querySelector('.track-art .lucide-image-off')) window.errorFrames++;
      }).observe(document, { childList: true, subtree: true });
    });
    let resume;
    const hold = new Promise(resolve => { resume = resolve; });
    await page.route('**/media/demo-cover-1.svg', async route => { await hold; await route.continue(); });
    await page.goto(`${server.resolvedUrls.local[0]}?room=bedside-demo`, { waitUntil: 'domcontentloaded' });
    const main = page.locator('#tutorial-like .track-art');
    await main.locator('.artwork-wait').waitFor();
    resume();
    await main.locator('img').waitFor();
    const change = src => page.evaluate(async src => {
      const player = (await import('/src/stores/player.js')).usePlayerStore();
      player.nowPlaying.music.coverUrl = src;
    }, src);
    let finish;
    const slow = new Promise(resolve => { finish = resolve; });
    await page.route('**/slow.svg', async route => {
      await slow;
      await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"/>' });
    });
    await change('/slow.svg');
    await main.locator('.artwork-wait').waitFor();
    await page.waitForTimeout(2000);
    assert.match(await main.locator('img').getAttribute('src'), /demo-cover-1/);
    await change('/media/demo-cover-2.svg');
    await main.locator('img[src$="demo-cover-2.svg"]').waitFor();
    assert.equal(await main.locator('img').count(), 2);
    finish();
    await main.locator('img[src$="demo-cover-1.svg"]').waitFor({ state: 'detached' });
    assert.equal(await main.locator('img').getAttribute('src'), '/media/demo-cover-2.svg');
    assert.equal(await page.evaluate(() => window.errorFrames), 0);
    await page.route('**/missing.svg', route => route.fulfill({ status: 404 }));
    await change('/missing.svg');
    await main.locator('.lucide-image-off').waitFor();
    await change('/media/demo-cover-3.svg');
    await main.locator('img').waitFor();
    assert.equal(await main.locator('.lucide-image-off').count(), 0);
    console.log(`PASS ${width}px: initial load, slow cover, skipped response, fade, failure and recovery`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
