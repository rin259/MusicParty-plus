import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const b = await chromium.launch({ args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 390, height: 800 } })).newPage();
await p.addInitScript(() => {
  const apply = () => {
    const s = document.documentElement.style;
    document.documentElement.setAttribute('data-host', 'android');
    s.setProperty('--inset-top', '24px');
    s.setProperty('--inset-bottom', '16px');
  };
  document.addEventListener('DOMContentLoaded', apply);
});
await p.goto(`http://127.0.0.1:${server.httpServer.address().port}/?room=bedside-demo`);
await p.waitForTimeout(2000);
console.log(await p.evaluate(() => {
  const shape = el => el && ({
    tag: el.tagName, cls: (el.className || '').toString().slice(0, 40),
    h: Math.round(el.getBoundingClientRect().height),
    top: Math.round(el.getBoundingClientRect().top),
    bottom: Math.round(el.getBoundingClientRect().bottom),
    boxSizing: getComputedStyle(el).boxSizing,
    pt: getComputedStyle(el).paddingTop, pb: getComputedStyle(el).paddingBottom
  });
  const app = document.querySelector('.h-app');
  const chain = [];
  let n = app;
  for (let i = 0; i < 3 && n; i++, n = n.parentElement) chain.push(shape(n));
  const bar = document.getElementById('tutorial-pause-mobile')?.closest('.z-50');
  return { app: shape(app), chain, bar: shape(bar), vh: innerHeight, docH: document.documentElement.scrollHeight };
}));
await b.close(); await server.close();
