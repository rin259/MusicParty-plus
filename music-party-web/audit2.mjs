import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const port = server.httpServer.address().port;
const b = await chromium.launch({ args: ['--no-sandbox'] });
const MOBILE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1';
const out = [];

const check = async (label, ua, w, h, steps) => {
  const ctx = await b.newContext({ userAgent: ua, viewport: { width: w, height: h }, isMobile: !!ua, hasTouch: !!ua });
  await ctx.addInitScript(() => { localStorage.setItem('mp_tutorial_done_v1','true'); localStorage.setItem('mp_username','T'); });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/?room=bedside-demo`);
  await p.waitForTimeout(2000);
  if (steps) await steps(p);
  const r = await p.evaluate(() => {
    const fixed = [...document.querySelectorAll('*')].filter(e => {
      const cs = getComputedStyle(e); return cs.position === 'fixed' && e.getBoundingClientRect().height > 20;
    });
    const dialogs = [...document.querySelectorAll('[role="dialog"]')].map(d => {
      const b = d.getBoundingClientRect();
      return { h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom), fits: b.top >= -1 && b.bottom <= innerHeight + 1 };
    });
    return {
      overflowX: document.documentElement.scrollWidth > innerWidth,
      dialogs,
      tinyTargets: [...document.querySelectorAll('button, a, input')]
        .filter(e => { const b = e.getBoundingClientRect(); return b.height > 0 && (b.height < 32 || b.width < 32); })
        .map(e => (e.getAttribute('aria-label') || e.textContent.trim().slice(0, 12) || e.tagName)).slice(0, 8)
    };
  });
  out.push({ label, ...r, errs });
  await ctx.close();
};

await check('320 房间', MOBILE, 320, 568);
await check('390 房间', MOBILE, 390, 844);
await check('320 搜索弹窗', MOBILE, 320, 568, p => p.evaluate(() => document.getElementById('tutorial-search-mobile')?.click()));
await check('768 搜索弹窗', undefined, 768, 1024, async p => { await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.getAttribute('aria-label') === '添加歌曲'); b?.click(); }); });
await check('1440 房间', undefined, 1440, 900);
console.log(JSON.stringify(out, null, 1));
await b.close(); await server.close();
