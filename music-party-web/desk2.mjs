import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const port = server.httpServer.address().port;
const b = await chromium.launch({ args: ['--no-sandbox'] });
const out = [];
for (const w of [768, 1440]) {
  const p = await (await b.newContext({ viewport: { width: w, height: 900 } })).newPage();
  await p.goto(`http://127.0.0.1:${port}/?room=bedside-demo`);
  await p.waitForTimeout(1600);
  await p.evaluate(() => { const el = [...document.querySelectorAll('button')].find(x => x.getAttribute('aria-label') === '添加歌曲'); el?.click(); });
  await p.waitForTimeout(500);
  const r = await p.evaluate(() => {
    const d = document.querySelector('[role="dialog"]')?.getBoundingClientRect();
    return d ? { top: Math.round(d.top), bottom: Math.round(d.bottom), fits: d.top >= 0 && d.bottom <= innerHeight } : { none: true };
  });
  out.push({ w, ...r });
  await p.context().close();
}
console.log(JSON.stringify(out));
await b.close(); await server.close();
