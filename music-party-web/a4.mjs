import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const port = server.httpServer.address().port;
const b = await chromium.launch({ args: ['--no-sandbox'] });
const out = [];
for (const w of [320, 390]) {
  const ctx = await b.newContext({ viewport: { width: w, height: w === 320 ? 568 : 844 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1' });
  await ctx.addInitScript(() => { localStorage.setItem('mp_tutorial_done_v1','true'); localStorage.setItem('mp_username','T'); });
  const p = await ctx.newPage();
  await p.goto(`http://127.0.0.1:${port}/?room=bedside-demo`);
  await p.waitForTimeout(1800);
  // 打开聊天（底栏有输入框，最容易被提示条盖）
  await p.evaluate(() => document.getElementById('tutorial-chat-mobile')?.click());
  await p.waitForTimeout(500);
  const r = await p.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === '点击开启声音');
    const input = document.querySelector('input[placeholder*="TYPE"], input[placeholder*="消息"], textarea');
    const bar = document.getElementById('tutorial-pause-mobile')?.closest('.z-50');
    const bb = btn?.getBoundingClientRect(), ib = input?.getBoundingClientRect(), br = bar?.getBoundingClientRect();
    const overlapBar = bb && br ? Math.max(0, bb.bottom - br.top) : 0;
    const overlapInput = bb && ib ? Math.max(0, Math.min(bb.bottom, ib.bottom) - Math.max(bb.top, ib.top)) : 0;
    return { btnTop: bb && Math.round(bb.top), barTop: br && Math.round(br.top), overlapBar: Math.round(overlapBar), overlapInput: Math.round(overlapInput) };
  });
  out.push({ w, ...r });
  await p.screenshot({ path: `/tmp/opencode/a4_${w}.png` });
  await ctx.close();
}
console.log(JSON.stringify(out));
await b.close(); await server.close();
