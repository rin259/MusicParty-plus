// 点赞不应让歌词闪回 NO LYRIC。
//
// 背景：歌词 watch 曾经返回数组（platform, id）。数组每次都是新参考，而点赞会
// 广播一次完整玩家状态、把 nowPlaying 整个换掉，watch 便判定「变了」，清空歌词
// 重抓——画面上就是闪一下 NO LYRIC。修法是把 watch 的取值并成纯量 key。
//
// 这支同时守住两件事：点赞不重抓；换歌仍要重抓。
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createMockRoomPlugin } from '../scripts/bedside-preview.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
process.chdir(WEB_ROOT);

const server = await createServer({
    root: WEB_ROOT,
    plugins: [createMockRoomPlugin()],
    server: { host: '127.0.0.1', port: 0, open: false }
});

let browser;
try {
    await server.listen();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });

    const page = await (await browser.newContext({
        viewport: { width: 390, height: 844 },
        colorScheme: 'dark'
    })).newPage();
    await page.addInitScript(() => {
        localStorage.setItem('mp_tutorial_done_v1', 'true');
        localStorage.setItem('mp_username', 'Tester');
    });

    const lyricRequests = [];
    // 让歌词接口慢一点，否则太快看不出来它被重抓过
    await page.route('**/api/music/lyric/**', async (route) => {
        lyricRequests.push(decodeURIComponent(route.request().url().split('/lyric/')[1]));
        await new Promise((resolve) => setTimeout(resolve, 400));
        await route.continue();
    });

    await page.goto(`${origin}/?room=bedside-demo`);
    await page.waitForSelector('#tutorial-like', { timeout: 30000 });
    await page.waitForTimeout(3000);

    assert.ok(lyricRequests.length > 0, '开场就该抓过歌词');

    // 1) 点赞：不许重抓，也不许出现 NO LYRIC
    const beforeLike = lyricRequests.length;
    await page.evaluate(() => {
        window.__sawNoLyric = false;
        window.__observer = new MutationObserver(() => {
            if (document.body.innerText.includes('NO LYRIC')) window.__sawNoLyric = true;
        });
        window.__observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await page.locator('#tutorial-like').click();
    await page.waitForTimeout(2500);

    const added = lyricRequests.length - beforeLike;
    const sawNoLyric = await page.evaluate(() => window.__sawNoLyric);
    assert.equal(added, 0, `点赞不该重抓歌词，实际多了 ${added} 次（${lyricRequests.slice(beforeLike).join(', ')}）`);
    assert.equal(sawNoLyric, false, '点赞过程中不该出现 NO LYRIC');
    assert.match(await page.evaluate(() => document.body.innerText), /We can|Almost|Chasing/, '歌词应一直显示');

    // 2) 换歌：仍要重抓，否则歌词会停在上一首
    await page.evaluate(() => { window.__observer?.disconnect(); });
    const beforeSkip = lyricRequests.length;
    await page.locator('#tutorial-skip-mobile').click();
    await page.waitForTimeout(3500);
    assert.ok(lyricRequests.length > beforeSkip, '换歌必须重抓歌词');

    console.log(JSON.stringify({
        lyricRequests,
        likeAdded: added,
        skipAdded: lyricRequests.length - beforeSkip
    }));
    console.log('lyric-like-stability: ok');
} finally {
    await browser?.close();
    await server.close();
}
