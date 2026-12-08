import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const port = server.httpServer.address().port;
const b = await chromium.launch({ args: ['--no-sandbox'] });
const out = [];
for (const [w, h, ins] of [[320, 568, true], [390, 844, true], [768, 1024, false], [1440, 900, false]]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage();
  if (ins) await p.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const s = document.documentElement.style;
    document.documentElement.setAttribute('data-host','android');
    s.setProperty('--inset-top','24px'); s.setProperty('--inset-bottom','16px');
  }));
  await p.goto(`http://127.0.0.1:${port}/?room=bedside-demo`);
  await p.waitForTimeout(1800);
  const r = await p.evaluate(() => {
    const h = [...document.querySelectorAll('header')].find(x => x.getBoundingClientRect().height > 0);
    const bar = document.getElementById('tutorial-pause-mobile')?.closest('.z-50');
    return {
      headerH: h ? Math.round(h.getBoundingClientRect().height) : 0,
      barGap: bar ? Math.round(innerHeight - bar.getBoundingClientRect().bottom) : null,
      overflowX: document.documentElement.scrollWidth > innerWidth,
      hasMP: !!document.querySelector('header h1')
    };
  });
  out.push({ vp: `${w}x${h}`, ...r });
  if (w === 320 || w === 390) await p.screenshot({ path: `/tmp/opencode/a5_${w}.png`, clip: { x: 0, y: 0, width: w, height: 80 } });
  await p.context().close();
}
console.log(JSON.stringify(out, null, 1));
await b.close(); await server.close();
