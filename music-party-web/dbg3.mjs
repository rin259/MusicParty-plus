import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const b = await chromium.launch({ args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 390, height: 800 } })).newPage();
await p.addInitScript(() => {
  document.addEventListener('DOMContentLoaded', () => {
    const s = document.documentElement.style;
    document.documentElement.setAttribute('data-host','android');
    s.setProperty('--inset-top','24px'); s.setProperty('--inset-bottom','16px');
  });
});
await p.goto(`http://127.0.0.1:${server.httpServer.address().port}/?room=bedside-demo`);
await p.waitForTimeout(2000);
console.log(await p.evaluate(() => {
  const app = document.querySelector('.h-app');
  const bar = document.getElementById('tutorial-pause-mobile')?.closest('.z-50');
  const shell = bar?.parentElement;
  const sh = shell?.getBoundingClientRect();
  return {
    appStyle: { h: getComputedStyle(app).height, mt: getComputedStyle(app).marginTop, of: getComputedStyle(app).overflow },
    appRect: app.getBoundingClientRect().toJSON(),
    shellCls: (shell?.className||'').slice(0,70),
    shellRect: sh && { top: Math.round(sh.top), bottom: Math.round(sh.bottom), h: Math.round(sh.height) },
    barRect: bar && { top: Math.round(bar.getBoundingClientRect().top), bottom: Math.round(bar.getBoundingClientRect().bottom) },
    vh: innerHeight
  };
}));
await b.close(); await server.close();
