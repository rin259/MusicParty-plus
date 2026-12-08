import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const b = await chromium.launch({ args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
await p.goto(`http://127.0.0.1:${server.httpServer.address().port}/?room=bedside-demo`);
await p.waitForTimeout(2200);
console.log(JSON.stringify(await p.evaluate(() => {
  const h = [...document.querySelectorAll('header')].find(x => x.getBoundingClientRect().height > 0);
  const hr = h.getBoundingClientRect();
  const cs = getComputedStyle(h);
  const wrap = h.querySelector('.flex.items-center.gap-1, .flex.items-center.gap-2') || h.lastElementChild;
  const wr = wrap?.getBoundingClientRect();
  const btns = [...h.querySelectorAll('button')].filter(x => x.getBoundingClientRect().height > 0)
    .map(x => { const r = x.getBoundingClientRect(); return { l: (x.getAttribute('aria-label')||'').slice(0,8), top: Math.round(r.top - hr.top), bottomGap: Math.round(hr.bottom - r.bottom) }; })
    .filter(b => b.top < 60);
  return { headerH: Math.round(hr.height), padTop: cs.paddingTop, padBottom: cs.paddingBottom, wrapH: Math.round(wr?.height||0), btns };
})));
await b.close(); await server.close();
