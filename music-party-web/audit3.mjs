import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const port = server.httpServer.address().port;
const b = await chromium.launch({ args: ['--no-sandbox'] });
const MOBILE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1';
const out = [];

for (const [label, w, h, dark, url, tap] of [
  ['landing 320', 320, 568, false, '/', null],
  ['landing 390 深色', 390, 844, true, '/', null],
  ['房间 320 深色', 320, 568, true, '/?room=bedside-demo', null],
  ['聊天面板 390', 390, 844, false, '/?room=bedside-demo', 'tutorial-chat-mobile'],
  ['菜单抽屉 390', 390, 844, false, '/?room=bedside-demo', 'menu'],
]) {
  const ctx = await b.newContext({ userAgent: MOBILE, viewport: { width: w, height: h }, isMobile: true, hasTouch: true, colorScheme: dark ? 'dark' : 'light' });
  await ctx.addInitScript(() => { localStorage.setItem('mp_tutorial_done_v1','true'); localStorage.setItem('mp_username','T'); });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${port}${url}`);
  await p.waitForTimeout(1800);
  if (tap === 'tutorial-chat-mobile') await p.evaluate(() => document.getElementById('tutorial-chat-mobile')?.click());
  if (tap === 'menu') await p.evaluate(() => [...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === '打开菜单')?.click());
  await p.waitForTimeout(600);
  const r = await p.evaluate(() => {
    const panels = [...document.querySelectorAll('[role="dialog"], aside, .fixed')].filter(e => e.getBoundingClientRect().height > 100);
    return {
      overflowX: document.documentElement.scrollWidth > innerWidth,
      overflowing: panels.filter(e => { const b = e.getBoundingClientRect(); return b.bottom > innerHeight + 2 || b.top < -2; }).map(e => (e.id || e.className).toString().slice(0, 24)),
      clippedText: [...document.querySelectorAll('h1,h2,button span')].filter(e => e.scrollWidth > e.clientWidth + 2 && e.getBoundingClientRect().width > 0).length
    };
  });
  out.push({ label, ...r, errs });
  await p.screenshot({ path: `/tmp/opencode/a3_${label.replace(/\s/g, '_')}.png` });
  await ctx.close();
}
console.log(JSON.stringify(out, null, 1));
await b.close(); await server.close();
