import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const port = server.httpServer.address().port;
const b = await chromium.launch({ args: ['--no-sandbox'] });
const out = [];
for (const [w, h] of [[320, 568], [390, 720], [390, 844]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1' });
  await ctx.addInitScript(() => { localStorage.setItem('mp_tutorial_done_v1','true'); localStorage.setItem('mp_username','T'); });
  const p = await ctx.newPage();
  await p.goto(`http://127.0.0.1:${port}/?room=bedside-demo`);
  await p.waitForTimeout(2000);
  await p.evaluate(() => document.getElementById('tutorial-search-mobile')?.click());
  await p.waitForTimeout(900);
  const r = await p.evaluate(() => {
    const d = document.querySelector('[role="dialog"]');
    if (!d) return { none: true };
    const rr = d.getBoundingClientRect();
    // 头部是否吃掉大半高度
    const head = d.querySelector('.border-b');
    const hh = head?.getBoundingClientRect();
    return {
      dialogH: Math.round(rr.height), viewport: innerHeight,
      overflow: Math.round(rr.height - innerHeight),
      headH: hh ? Math.round(hh.height) : 0,
      headShare: hh ? Math.round(hh.height / rr.height * 100) : 0,
      docOverflowX: document.documentElement.scrollWidth > innerWidth
    };
  });
  out.push({ vp: `${w}x${h}`, ...r });
  await p.screenshot({ path: `/tmp/opencode/dlg_${w}x${h}.png` });
  await ctx.close();
}
console.log(JSON.stringify(out, null, 1));
await b.close(); await server.close();
