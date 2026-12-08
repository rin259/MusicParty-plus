import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const port = server.httpServer.address().port;
const b = await chromium.launch({ args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
await p.addInitScript(() => {
  window.__probe = { ticks: 0 };
  const orig = window.setInterval;
  window.setInterval = function (fn, ms) { if (ms === 250) return orig(function () { window.__probe.ticks++; fn(); }, ms); return orig.apply(window, arguments); };
});
await p.goto(`http://127.0.0.1:${port}/?room=bedside-demo`);
await p.waitForTimeout(2500);
const snap = async (label) => p.evaluate(async (l) => {
  const t0 = window.__probe.ticks;
  await new Promise(r => setTimeout(r, 5000));
  return { label: l, ticks: window.__probe.ticks - t0 };
}, label);
const fg = await snap('fg');
await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
const bg = await snap('bg');
console.log(JSON.stringify({ fg, bg }));
await b.close(); await server.close();
