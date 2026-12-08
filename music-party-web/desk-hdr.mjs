import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const b = await chromium.launch({ args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await p.goto(`http://127.0.0.1:${server.httpServer.address().port}/?room=bedside-demo`);
await p.waitForTimeout(1800);
console.log(JSON.stringify(await p.evaluate(() => {
  const h = [...document.querySelectorAll('header')].find(x => x.getBoundingClientRect().height > 0);
  const hr = h.getBoundingClientRect();
  return { headerH: Math.round(hr.height), overflowX: document.documentElement.scrollWidth > innerWidth };
})));
await p.screenshot({ path: '/tmp/opencode/h_desk.png', clip: { x: 0, y: 0, width: 1440, height: 110 } });
await b.close(); await server.close();
