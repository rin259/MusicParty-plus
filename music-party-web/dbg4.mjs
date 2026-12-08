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
  return [...app.children].map(c => {
    const r = c.getBoundingClientRect();
    const cs = getComputedStyle(c);
    return { tag: c.tagName, cls: (c.className||'').toString().slice(0,45),
      h: Math.round(r.height), top: Math.round(r.top), pb: cs.paddingBottom, pt: cs.paddingTop, mt: cs.marginTop };
  });
}));
await b.close(); await server.close();
