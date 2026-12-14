// Real App fixture with mocked API/socket only. Uses existing Playwright installation.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), server: { host: '127.0.0.1', port: 0, open: false } });
let browser;
const output = process.env.THEME_SCREENSHOTS;
try {
    if (output) await mkdir(output, { recursive: true });
    await server.listen();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ['--no-sandbox'] });
    const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, colorScheme: 'light' });
    let fontMatchCalls = 0;
    await context.route(`${origin}/api/**`, route => {
        const reqUrl = new URL(route.request().url());
        const path = reqUrl.pathname;
        const room = { id: 'main', name: '主题测试房间', visibility: 'public', hasPassword: false, onlineCount: 0 };
        let data;
        if (path === '/api/fonts/match') {
            fontMatchCalls++;
            const q = (reqUrl.searchParams.get('name') || '').trim();
            data = q === '霞鹜文楷'
                ? { matched: true, provider: 'zeoseven', id: '292', family: '霞鹜文楷', displayName: '霞鹜文楷', format: 'css', url: 'https://fontsapi.zeoseven.com/292/main/result.css', catalogReady: true, catalogVersion: 'test' }
                : { matched: false, provider: null, id: null, family: null, displayName: null, format: null, url: null, catalogReady: true, catalogVersion: 'test' };
        } else {
            data = path.includes('/lyric/') ? '' : path === '/api/config' ? { authorName: 'ThorNex', backWords: 'MUSIC PARTY' }
                : path.includes('/rooms') ? [room]
                    : path.includes('/search/albums') ? [{ id: 'album', name: '一张专辑', artist: '歌手', trackCount: 1 }]
                        : path === '/api/search' ? [{ id: 'song', name: 'Test Song', artists: ['Artist'], platform: 'netease', duration: 1000 }] : [];
        }
        return route.fulfill({ json: data });
    });
    await context.route('https://fonts.googleapis.com/**', route => route.abort());
    await context.route('https://fonts.gstatic.com/**', route => route.abort());
    await context.route('https://fonts.loli.net/**', route => route.abort());
    await context.route('https://gstatic.loli.net/**', route => route.abort());
    await context.route('https://fontsapi.zeoseven.com/**', route => {
        if (route.request().url() === 'https://fontsapi.zeoseven.com/292/main/result.css') {
            return route.fulfill({
                status: 200,
                contentType: 'text/css; charset=utf-8',
                headers: { 'access-control-allow-origin': '*' },
                body: '@font-face{font-family:"LXGW WenKai";src:local("serif");}'
            });
        }
        return route.abort();
    });
    await context.addInitScript(() => localStorage.setItem('mp_tutorial_done_v1', 'true'));
    await context.route(`${origin}/cover-blue.svg`, route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#205be0"/></svg>' }));
    await context.route(`${origin}/cover-red.svg`, route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#e02535"/></svg>' }));
    await context.route(`${origin}/broken-cover`, route => route.fulfill({ status: 404, body: '' }));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const url = `${origin}/tests/fixtures/appearance.html`;
    const accent = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--accent'));
    const pref = () => page.evaluate(() => JSON.parse(localStorage.getItem('mp_appearance_v1') || 'null'));
    await page.goto(url);
    await page.getByRole('button', { name: '自定义主题', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '外观与主题' });
    await dialog.waitFor();
    const glass = dialog.getByRole('slider', { name: '玻璃透明度' });
    const face = () => page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--glass-face'));
    assert.equal(await glass.inputValue(), '20');
    await glass.fill('45');
    assert.equal(await face(), '0.55');
    assert.equal(await dialog.getByRole('button', { name: 'PingFang SC', exact: true }).count(), 0, 'preset font suggestion buttons removed');
    assert.equal(await dialog.getByLabel('导入字体文件', { exact: true }).count(), 1, 'font file import control present');
    // Online font match: ZeoSeven CSS resolves actual declared font-family ("LXGW WenKai") and caches match result.
    assert.equal(await dialog.getByLabel('等宽字体 (Mono)', { exact: true }).count(), 1, 'mono font input present');
    assert.equal(await dialog.getByLabel('歌词字体 (Lyric)', { exact: true }).count(), 1, 'lyric font input present');
    await dialog.getByLabel('界面字体 (Sans)', { exact: true }).fill('霞鹜文楷');
    await page.waitForTimeout(150);
    assert.equal(fontMatchCalls, 0, 'typing alone must not hit online font index');
    await dialog.getByRole('button', { name: '搜索匹配', exact: true }).first().click();
    await dialog.getByText('来源：ZeoSeven Fonts（霞鹜文楷）', { exact: true }).waitFor();
    assert.ok((await page.evaluate(() => document.documentElement.style.getPropertyValue('--font-sans'))).startsWith('"LXGW WenKai", '));
    assert.equal(fontMatchCalls, 1, 'online font match hits backend once');
    // Independent lyric font updates --font-lyric without altering --font-mono
    await dialog.getByLabel('歌词字体 (Lyric)', { exact: true }).fill('serif');
    assert.ok((await page.evaluate(() => document.documentElement.style.getPropertyValue('--font-lyric'))).startsWith('serif, '));
    assert.ok(!(await page.evaluate(() => document.documentElement.style.getPropertyValue('--font-mono'))).startsWith('serif, '));
    await dialog.getByRole('button', { name: '恢复默认', exact: true }).nth(0).click();
    await dialog.getByRole('button', { name: '恢复默认', exact: true }).nth(2).click();
    await dialog.getByRole('button', { name: '海洋蓝', exact: true }).click();
    assert.equal(await accent(), '37 99 235'); assert.equal(await pref(), null, 'preview does not persist');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' }); assert.equal(await accent(), '249 115 22');
    assert.equal(await face(), '0.8');
    assert.equal(await page.getByRole('button', { name: '自定义主题', exact: true }).evaluate(el => document.activeElement === el), true, 'focus returns to launcher');
    await page.getByRole('button', { name: '自定义主题', exact: true }).click();
    await dialog.getByLabel('自定义强调色', { exact: true }).fill('#1122zz');
    await dialog.getByRole('button', { name: '保存设置', exact: true }).click();
    assert.ok(await dialog.isVisible()); assert.equal(await pref(), null);
    await dialog.getByRole('button', { name: '鸢尾紫', exact: true }).click();
    await glass.fill('32');
    await dialog.getByRole('button', { name: '深色', exact: true }).click();
    await dialog.getByRole('button', { name: '保存设置', exact: true }).click();
    assert.equal((await pref()).accent, '#8b5cf6');
    await page.reload(); await page.waitForFunction(() => window.appearanceFixture);
    assert.equal(await face(), '0.68');
    assert.equal(await accent(), '139 92 246');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    // Cross-tab sync including an open, unsaved draft.
    const other = await context.newPage(); await other.goto(url);
    await page.getByRole('button', { name: '自定义主题', exact: true }).click();
    await dialog.getByRole('button', { name: '玫瑰红', exact: true }).click();
    await other.getByRole('button', { name: '自定义主题', exact: true }).click();
    await other.getByRole('dialog', { name: '外观与主题' }).getByRole('button', { name: '海洋蓝', exact: true }).click();
    await other.getByRole('button', { name: '保存设置', exact: true }).click();
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--accent') === '37 99 235');
    await dialog.getByText('另一个标签页改过主题，这里已经跟上了。', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: '取消', exact: true }).click(); await other.close();
    // Import rejects bad JSON, previews valid schemas, and exports exactly that schema.
    await page.getByRole('button', { name: '自定义主题', exact: true }).click();
    await dialog.locator('summary').click();
    await dialog.getByLabel('主题 JSON', { exact: true }).fill('{bad');
    await dialog.getByRole('button', { name: '预览导入', exact: true }).click();
    assert.ok(await dialog.getByText('无法读取 JSON 主题文件', { exact: true }).isVisible());
    const imported = { ...(await pref()), mode: 'light', source: 'manual', accent: '#059669' };
    await dialog.getByLabel('主题 JSON', { exact: true }).fill(JSON.stringify(imported));
    await dialog.getByRole('button', { name: '预览导入', exact: true }).click();
    assert.equal(await accent(), '5 150 105');
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: '导出 JSON', exact: true }).click();
    assert.equal((await download).suggestedFilename(), 'music-party-theme.json');
    assert.equal(JSON.parse(await dialog.getByLabel('主题 JSON', { exact: true }).inputValue()).accent, '#059669');
    await dialog.getByRole('button', { name: '保存设置', exact: true }).click();
    // System live mode; Monet is an independent source, not a brightness mode.
    await page.getByRole('button', { name: '自定义主题', exact: true }).click();
    await dialog.getByRole('button', { name: '系统', exact: true }).click();
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await dialog.getByRole('button', { name: 'Monet · 跟随封面', exact: true }).click();
    await page.evaluate(() => { window.appearanceFixture.player.nowPlaying = { music: { id: 'cover', name: '封面测试', artists: ['Artist'], coverUrl: '/cover-blue.svg' } }; });
    await page.waitForFunction(() => window.appearanceFixture.appearance.snapshot.monetAccent);
    const blue = await accent();
    await page.evaluate(() => { window.appearanceFixture.player.nowPlaying.music.coverUrl = '/cover-red.svg'; });
    await page.waitForFunction(previous => document.documentElement.style.getPropertyValue('--accent') !== previous && window.appearanceFixture.appearance.snapshot.monetAccent, blue);
    await page.evaluate(() => { window.appearanceFixture.player.nowPlaying.music.coverUrl = '/broken-cover'; });
    await page.waitForFunction(() => window.appearanceFixture.appearance.snapshot.monetAccent === null);
    await dialog.getByRole('button', { name: '保存设置', exact: true }).click();
    await page.evaluate(() => { const f = window.appearanceFixture; f.room.info = { id: 'main', name: '主题测试房间' }; f.room.roomId = 'main'; f.room.entered = true; });
    await page.waitForFunction(() => document.querySelector('header button[aria-label="自定义主题"]'));
    // Responsive screen checks cover real landing, room and the native settings dialog.
    for (const width of [320, 390, 768, 1200]) {
        await page.setViewportSize({ width, height: 850 });
        await page.locator('main .mobile-cover').waitFor({ state: width < 768 ? 'visible' : 'hidden' });
        await page.waitForFunction(() => window.appearanceFixture && document.querySelector('header'));
        if (width < 1280) {
            await page.getByRole('button', { name: '打开菜单', exact: true }).click();
            const menu = page.getByRole('dialog', { name: '菜单', exact: true });
            await menu.getByRole('button', { name: '关闭菜单' }).waitFor();
            await page.waitForFunction(() => document.activeElement.closest('#mobile-menu'));
            await page.keyboard.press('Shift+Tab');
            assert.ok(await menu.evaluate(el => el.contains(document.activeElement)), 'reverse Tab stays in menu');
            await page.keyboard.press('Tab');
            assert.ok(await menu.evaluate(el => el.contains(document.activeElement)), 'Tab stays in menu');
        }
        if (output) await page.screenshot({ path: `${output}/before-settings-${width}.png` });
        await page.getByRole('button', { name: '自定义主题', exact: true }).click();
        await dialog.getByRole('button', { name: '手动配色', exact: true }).click();
        await dialog.getByRole('button', { name: '湖水青', exact: true }).click();
        const boxes = await dialog.evaluate(el => {
            const rect = el.getBoundingClientRect();
            return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, sw: el.scrollWidth, cw: el.clientWidth,
                footer: el.querySelector('footer').getBoundingClientRect().toJSON(), buttons: [...el.querySelectorAll('button')].filter(b => b.getBoundingClientRect().right > rect.right + 1).length };
        });
        assert.ok(boxes.left >= 0 && boxes.right <= width && boxes.top >= 0 && boxes.bottom <= 850, JSON.stringify(boxes));
        assert.ok(boxes.sw <= boxes.cw + 1); assert.equal(boxes.buttons, 0);
        assert.ok(boxes.footer.bottom <= 850 && boxes.footer.height >= 44, 'footer actions remain accessible');
        for (let i = 0; i < 25; i++) { await page.keyboard.press('Tab'); assert.ok(await dialog.evaluate(el => el.contains(document.activeElement))); }
        if (output) await page.screenshot({ path: `${output}/settings-${width}.png` });
        await dialog.getByRole('button', { name: '保存设置', exact: true }).click();
        if (width < 1280) {
            await page.getByRole('button', { name: '关闭菜单', exact: true }).last().click();
            await page.locator('#mobile-menu').waitFor({ state: 'hidden' });
        }
        if (output) await page.screenshot({ path: `${output}/room-${width}.png` });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    // Lite mode still has a discoverable appearance launcher.
    await page.evaluate(() => { window.appearanceFixture.ui.isLiteMode = true; });
    await page.getByRole('button', { name: '自定义主题', exact: true }).click();
    // 字体栏每个槽位也有「恢复默认」，用 footer 定位整体重置。
    await dialog.getByRole('contentinfo').getByRole('button', { name: '恢复默认', exact: true }).click();
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    assert.equal((await pref()).accent, '#0891b2', 'cancelled reset must retain last saved theme');
    await page.evaluate(() => { window.appearanceFixture.ui.isLiteMode = false; });
    await page.setViewportSize({ width: 1280, height: 850 });
    // All modal surfaces read the same tokens, including admin and search.
    await page.getByRole('button', { name: '添加歌曲', exact: true }).click();
    const searchDialog = page.getByRole('dialog', { name: '添加歌曲', exact: true });
    await searchDialog.getByRole('tab', { name: '网易云', exact: true }).click();
    await searchDialog.getByRole('textbox', { name: '搜索音乐', exact: true }).fill('test');
    await searchDialog.getByRole('textbox', { name: '搜索音乐', exact: true }).press('Enter');
    await searchDialog.getByText('Test Song', { exact: true }).waitFor();
    if (output) await page.screenshot({ path: `${output}/search-1200.png` });
    await searchDialog.getByRole('button', { name: '关闭搜索', exact: true }).click();
    await page.evaluate(() => { window.appearanceFixture.admin.showDashboard = true; });
    await page.getByRole('dialog', { name: '管理终端', exact: true }).waitFor();
    await page.getByRole('dialog', { name: '管理终端', exact: true }).evaluate(async el => {
        await Promise.all(el.parentElement.getAnimations().map(animation => animation.finished.catch(() => {})));
    });
    await page.waitForFunction(() => {
        const el = document.querySelector('#admin-dashboard-title')?.closest('[role="dialog"]')?.parentElement;
        return el && Number(getComputedStyle(el).opacity) === 1;
    });
    if (output) await page.screenshot({ path: `${output}/admin-1200.png` });
    await page.evaluate(() => { const f = window.appearanceFixture; f.admin.showDashboard = false; f.chat.isOpen = true; });
    await page.getByRole('dialog', { name: '管理终端', exact: true }).waitFor({ state: 'hidden' });
    if (output) await page.screenshot({ path: `${output}/chat-1200.png` });
    await page.evaluate(() => { const f = window.appearanceFixture; f.chat.isOpen = false; f.room.entered = false; });
    await page.getByRole('button', { name: '自定义主题', exact: true }).click();
    await dialog.getByRole('button', { name: '浅色', exact: true }).click();
    await dialog.getByRole('button', { name: '保存设置', exact: true }).click();
    for (const width of [390, 1200]) {
        await page.setViewportSize({ width, height: 850 });
        if (output) await page.screenshot({ path: `${output}/landing-light-${width}.png` });
    }
    // The synchronous head cache restores the saved palette before app/bootstrap modules execute.
    const cachedAccent = await accent();
    await page.route('**/src/main.js', route => route.abort());
    await page.route('**/src/themeBootstrap.js', route => route.abort());
    await page.goto(origin);
    assert.equal(await accent(), cachedAccent);
    assert.deepEqual(errors, []);
    console.log('PASS appearance: preview/cancel/save/reload, cross-tab, import/export, system, Monet, keyboard, 4 widths, room/lite');
    await context.close();
} finally { await browser?.close(); await server.close(); }
