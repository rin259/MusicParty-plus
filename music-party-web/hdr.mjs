import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const port = server.httpServer.address().port;
const b = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await b.newContext({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.addInitScript(() => { localStorage.setItem('mp_tutorial_done_v1','true'); localStorage.setItem('mp_username','T'); localStorage.setItem('mp_user_token','t'); });
const p = await ctx.newPage();
await p.goto(`http://127.0.0.1:${port}/?room=bedside-demo`);
await p.waitForSelector('header', { timeout: 15000 });
await p.waitForTimeout(1200);
console.log(JSON.stringify(await p.evaluate(() => {
  const h = document.querySelector('header');
  const hr = h.getBoundingClientRect();
  const btns = [...h.querySelectorAll('button')].filter(x => x.getBoundingClientRect().height > 0).map(x => {
    const r = x.getBoundingClientRect();
    return { label: (x.getAttribute('aria-label')||x.textContent.trim()).slice(0,10), h: Math.round(r.height), w: Math.round(r.width), gapBottom: Math.round(hr.bottom - r.bottom) };
  });
  return { headerH: Math.round(hr.height), btns };
})));
await b.close(); await server.close();
