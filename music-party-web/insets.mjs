import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const port = server.httpServer.address().port;
const b = await chromium.launch({ args: ['--no-sandbox'] });
const out = [];
for (const [label, inject] of [['浏览器 env=0', false], ['App 注入 24/16', true]]) {
  const p = await (await b.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  if (inject) {
    await p.addInitScript(() => {
      const apply = () => {
        const s = document.documentElement.style;
        document.documentElement.setAttribute('data-host', 'android');
        s.setProperty('--inset-top', '24px');
        s.setProperty('--inset-bottom', '16px');
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply);
      else apply();
    });
  }
  await p.goto(`http://127.0.0.1:${port}/?room=bedside-demo`);
  await p.waitForTimeout(2000);
  const r = await p.evaluate(() => {
    const h = [...document.querySelectorAll('header')].find(x => x.getBoundingClientRect().height > 0);
    const bar = document.getElementById('tutorial-pause-mobile')?.closest('.z-50');
    return {
      headerTop: h ? Math.round(h.getBoundingClientRect().top) : null,
      appPadTop: getComputedStyle(document.querySelector('.h-app')).paddingTop,
      barBottomGap: bar ? Math.round(innerHeight - bar.getBoundingClientRect().bottom) : null,
      docOverflowX: document.documentElement.scrollWidth > innerWidth
    };
  });
  out.push({ label, ...r });
  await p.context().close();
}
console.log(JSON.stringify(out, null, 1));
await b.close(); await server.close();
