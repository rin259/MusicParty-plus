import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const port = server.httpServer.address().port;
const b = await chromium.launch({ args: ['--no-sandbox'] });
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1';
const cases = [
  ['菜单抽屉', p => p.evaluate(() => [...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === '打开菜单')?.click())],
  ['聊天面板', p => p.evaluate(() => document.getElementById('tutorial-chat-mobile')?.click())],
  ['搜索弹窗', p => p.evaluate(() => document.getElementById('tutorial-search-mobile')?.click())],
];
const out = [];
for (const [label, act] of cases) {
  const ctx = await b.newContext({ userAgent: UA, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { localStorage.setItem('mp_tutorial_done_v1','true'); localStorage.setItem('mp_username','T'); });
  const p = await ctx.newPage();
  await p.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const s = document.documentElement.style;
    document.documentElement.setAttribute('data-host','android');
    s.setProperty('--inset-top','47px'); s.setProperty('--inset-bottom','34px');
  }));
  await p.goto(`http://127.0.0.1:${port}/?room=bedside-demo`);
  await p.waitForTimeout(1800);
  await act(p);
  await p.waitForTimeout(600);
  const r = await p.evaluate(() => {
    const el = [...document.querySelectorAll('[role="dialog"], #mobile-menu')].find(e => e.getBoundingClientRect().height > 60);
    if (!el) return { none: true };
    const b = el.getBoundingClientRect();
    return { top: Math.round(b.top), bottom: Math.round(b.bottom), clearTop: b.top >= 47 - 1, clearBottom: b.bottom <= innerHeight - 34 + 1 };
  });
  out.push({ label, ...r });
  await p.screenshot({ path: `/tmp/opencode/fz_${label}.png` });
  await ctx.close();
}
console.log(JSON.stringify(out, null, 1));
await b.close(); await server.close();
