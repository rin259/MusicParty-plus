import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const port = server.httpServer.address().port;
const b = await chromium.launch({ args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
await p.goto(`http://127.0.0.1:${port}/?room=bedside-demo`);
await p.waitForTimeout(2000);
// 统计 5 秒内可见态与隐藏态的同步 tick 次数
const measure = () => p.evaluate(async (ms) => {
  let ticks = 0;
  const orig = window.setInterval;
  return await new Promise(r => {
    const t0 = performance.now();
    const probe = setInterval(() => { ticks++; }, 250);
    setTimeout(() => { clearInterval(probe); r({ ticks, ms: Math.round(performance.now() - t0) }); }, ms);
  });
}, 5000);
const fg = await measure();
await p.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }));
const bg = await measure();
console.log(JSON.stringify({ fg, bg, stillRunning: bg.ticks > 0 }));
await b.close(); await server.close();
