import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const port = server.httpServer.address().port;
const b = await chromium.launch({ args: ['--no-sandbox'] });
const out = [];
for (const [w, h, top, bottom] of [[320, 568, 24, 16], [320, 568, 0, 0], [390, 844, 24, 16], [390, 844, 0, 0]]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage();
  if (top || bottom) {
    await p.addInitScript(([t, bo]) => {
      document.addEventListener('DOMContentLoaded', () => {
        const s = document.documentElement.style;
        document.documentElement.setAttribute('data-host', 'android');
        s.setProperty('--inset-top', t + 'px'); s.setProperty('--inset-bottom', bo + 'px');
      });
    }, [top, bottom]);
  }
  await p.goto(`http://127.0.0.1:${port}/?room=bedside-demo`);
  await p.waitForTimeout(1800);
  const r = await p.evaluate(() => {
    const h = [...document.querySelectorAll('header')].find(x => x.getBoundingClientRect().height > 0);
    const bar = document.getElementById('tutorial-pause-mobile')?.closest('.z-50');
    const app = document.querySelector('.h-app');
    return {
      headerTop: h ? Math.round(h.getBoundingClientRect().top) : null,
      barGap: bar ? Math.round(innerHeight - bar.getBoundingClientRect().bottom) : null,
      appBottom: Math.round(app.getBoundingClientRect().bottom),
      vh: innerHeight,
      overflowX: document.documentElement.scrollWidth > innerWidth,
      // 关键：内容是否被底栏压住
      contentBottom: Math.round(document.querySelector('.mp-scroll')?.getBoundingClientRect().bottom || 0)
    };
  });
  out.push({ vp: `${w}x${h}`, insets: `${top}/${bottom}`, ...r });
  await p.context().close();
}
console.log(JSON.stringify(out, null, 1));
await b.close(); await server.close();
