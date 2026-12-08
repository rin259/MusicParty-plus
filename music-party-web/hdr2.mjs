import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const b = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
await ctx.addInitScript(() => { localStorage.setItem('mp_tutorial_done_v1','true'); localStorage.setItem('mp_username','T'); });
const p = await ctx.newPage();
await p.goto(`http://127.0.0.1:${server.httpServer.address().port}/?room=bedside-demo`);
await p.waitForTimeout(2500);
console.log(JSON.stringify(await p.evaluate(() => {
  const hs = [...document.querySelectorAll('header')];
  return {
    count: hs.length,
    info: hs.map(h => ({ cls: h.className.slice(0,60), h: Math.round(h.getBoundingClientRect().height), w: Math.round(h.getBoundingClientRect().width) })),
    btns: [...document.querySelectorAll('header button')].map(x => ({ l: (x.getAttribute('aria-label')||x.textContent.trim()).slice(0,10), c: x.className.slice(0,50) }))
  };
})));
await b.close(); await server.close();
