import { createServer } from 'vite';
import { createMockRoomPlugin } from './scripts/bedside-preview.mjs';
import { chromium } from 'playwright';
const server = await createServer({ root: process.cwd(), plugins: [createMockRoomPlugin()], server: { host:'127.0.0.1', port: 0 } });
await server.listen();
const b = await chromium.launch({ args: ['--no-sandbox'] });
for (const w of [320, 390]) {
  const p = await (await b.newContext({ viewport: { width: w, height: 300 } })).newPage();
  await p.goto(`http://127.0.0.1:${server.httpServer.address().port}/?room=bedside-demo`);
  await p.waitForTimeout(1800);
  await p.screenshot({ path: `/tmp/opencode/h_${w}.png`, clip: { x: 0, y: 0, width: w, height: 90 } });
  await p.context().close();
}
await b.close(); await server.close();
