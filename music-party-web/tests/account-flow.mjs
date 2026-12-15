import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';

// Run against an isolated server with a cached audio fixture queued in main.
const base = process.env.MP_ACCOUNT_TEST_URL;
assert.ok(base, 'Set MP_ACCOUNT_TEST_URL to an isolated MusicParty instance');
const browser = await chromium.launch({ args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const username = `qa-${randomUUID().slice(0, 12)}`;
const password = `First test password ${randomUUID()}`;
const nextPassword = `Second test password ${randomUUID()}`;
const intent = { 'X-MusicParty-Intent': '1' };
const account = '/api/account';
const stageAdmin = process.env.MP_ACCOUNT_TEST_ADMIN;
const legacy = process.env.MP_ACCOUNT_TEST_LEGACY;
const errors = [];

async function page(viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.addInitScript(() => { localStorage.setItem('mp_tutorial_done_v1', 'true'); });
  page.on('pageerror', error => errors.push(error.message));
  return page;
}

async function api(page, path, options = {}) {
  const response = await page.request.fetch(new URL(path, base).href, { ...options, headers: { ...intent, ...options.headers } });
  assert.equal(response.status(), options.expect ?? 200, `${options.method ?? 'GET'} ${path}: ${await response.text()}`);
  return response.status() === 204 ? null : response.json();
}

try {
  const desktop = await page({ width: 1440, height: 900 });
  const mobile = await page({ width: 390, height: 840 });
  const guest = await page({ width: 768, height: 800 });
  await desktop.goto(base);
  await desktop.getByRole('button', { name: '账号', exact: true }).click();
  const panel = desktop.getByRole('dialog', { name: '登录', exact: true });
  await panel.getByRole('button', { name: '创建账号' }).click();
  const form = desktop.locator('dialog.account-panel form').first();
  await form.getByLabel('账号名').fill(username);
  await form.getByLabel('显示昵称').fill(`QA ${username}`);
  await form.getByLabel('新密码').fill(password);
  await form.getByRole('button', { name: '创建账号' }).click();
  const recovery = await desktop.locator('dialog.account-panel code').textContent();
  assert.match(recovery, /^[A-Za-z0-9_-]{32}$/);
  await desktop.getByRole('button', { name: '已保存' }).click();
  assert.equal((await api(desktop, account)).account.username, username);
  assert.equal(await desktop.evaluate(() => document.cookie.includes('mp_session=')), false);
  assert.ok((await desktop.context().cookies()).find(cookie => cookie.name === 'mp_session')?.httpOnly);
  await desktop.getByRole('button', { name: '开启记录' }).click();
  await desktop.getByRole('button', { name: '暂停记录' }).waitFor();
  if (process.env.MP_ACCOUNT_TEST_CAPTURE) await desktop.locator('dialog.account-panel').screenshot({ path: `${process.env.MP_ACCOUNT_TEST_CAPTURE}-desktop.png` });
  await desktop.getByRole('button', { name: '关闭账号' }).click();

  await mobile.goto(base);
  await mobile.getByRole('button', { name: '账号', exact: true }).click();
  await mobile.getByLabel('账号名').fill(username);
  await mobile.getByLabel('密码', { exact: true }).fill(password);
  await mobile.getByRole('button', { name: '登录', exact: true }).click();
  const tabs = mobile.getByRole('navigation', { name: '账号面板' });
  await tabs.getByRole('button', { name: '概览' }).waitFor();
  const mobileSession = (await api(mobile, account)).sessionId;
  const devices = await api(desktop, `${account}/devices`);
  assert.equal(devices.length, 2);
  assert.ok(devices.some(device => device.id === mobileSession && !device.current));
  const bounds = await mobile.locator('dialog.account-panel').boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.height <= 840);
  if (process.env.MP_ACCOUNT_TEST_CAPTURE) await mobile.locator('dialog.account-panel').screenshot({ path: `${process.env.MP_ACCOUNT_TEST_CAPTURE}-mobile.png` });
  await mobile.setViewportSize({ width: 320, height: 640 });
  const records = Array.from({ length: 21 }, (_, index) => ({
    playback: `qa-${index}`, title: `听歌记录 ${index + 1}`, artists: 'QA Artist',
    at: Date.now() - index * 60_000, milliseconds: 60_000
  }));
  await mobile.route('**/api/account/listening?**', route => {
    const params = new URL(route.request().url()).searchParams;
    const offset = Number(params.get('offset'));
    const limit = Number(params.get('limit'));
    const filtered = records.filter(record => record.title.includes(params.get('query') || ''));
    return route.fulfill({ json: {
      milliseconds: 987654321000, plays: 12345678, tracks: 9876543,
      days: Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`2026-01-${String(index + 1).padStart(2, '0')}`, 60000])),
      songs: [{ label: '听歌记录 21', count: 1, milliseconds: 60_000 }],
      artists: [{ label: 'QA Artist', count: 21, milliseconds: 1_260_000 }],
      history: filtered.slice(offset, offset + limit), historyTotal: filtered.length, more: offset + limit < filtered.length
    } });
  });
  await mobile.getByRole('button', { name: '近 7 天', exact: true }).click();
  await mobile.locator('.account-trend button').last().waitFor({ state: 'attached' });
  const profileLayout = await mobile.locator('dialog.account-panel').evaluate(dialog => {
    const ranges = [...dialog.querySelectorAll('.account-period button')];
    const active = ranges.find(button => button.getAttribute('aria-pressed') === 'true');
    return {
      overflow: dialog.scrollWidth - dialog.clientWidth,
      separator: getComputedStyle(active).borderInlineStartColor,
      underlineWidth: parseFloat(getComputedStyle(active, '::after').width),
      activeWidth: active.clientWidth,
      neutralSeparator: getComputedStyle(ranges[2]).borderInlineStartColor,
      tapWidths: [...ranges, ...dialog.querySelectorAll('.account-trend button')].map(button => button.getBoundingClientRect().width),
      metricsFit: [...dialog.querySelectorAll('.account-metrics dd')].every(value => value.scrollWidth <= value.clientWidth + 1)
    };
  });
  assert.ok(profileLayout.overflow <= 1 && profileLayout.metricsFit, JSON.stringify(profileLayout));
  assert.equal(profileLayout.separator, profileLayout.neutralSeparator);
  assert.ok(Math.abs(profileLayout.underlineWidth - profileLayout.activeWidth) < 1);
  assert.ok(profileLayout.tapWidths.every(width => width >= 44));
  const rankings = mobile.getByRole('button', { name: '查看排行榜' });
  assert.equal(await mobile.locator('.account-history-row').count(), 0);
  assert.equal(await mobile.getByLabel('排行榜排序').count(), 0);
  await rankings.click();
  const rankSort = mobile.getByLabel('排行榜排序');
  await rankSort.selectOption('count');
  await mobile.getByRole('button', { name: '歌手', exact: true }).click();
  await mobile.getByRole('button', { name: /QA Artist/ }).waitFor();
  await mobile.getByRole('button', { name: '歌曲', exact: true }).click();
  await mobile.getByRole('button', { name: /听歌记录 21/ }).click();
  const historySearch = mobile.getByLabel('搜索聆听记录');
  assert.equal(await historySearch.inputValue(), '听歌记录 21');
  await tabs.getByRole('button', { name: '概览' }).click();
  const trendDay = mobile.locator('.account-trend button').first();
  await trendDay.click();
  assert.equal(await mobile.getByLabel('按日期筛选记录').inputValue(), '2026-01-01');
  await mobile.getByRole('button', { name: '清除日期' }).click();
  const pager = mobile.getByRole('navigation', { name: '播放记录分页' });
  const rows = mobile.locator('.account-history-row');
  const nextPage = pager.getByRole('button', { name: '下一页' });
  await pager.getByText('第 1 / 3 页').waitFor();
  assert.equal(await rows.count(), 10);
  const pagerTop = (await pager.boundingBox()).y;
  const list = mobile.getByRole('region', { name: '播放记录列表' });
  await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
  assert.ok(await list.evaluate(el => el.scrollTop > 0));
  assert.equal((await pager.boundingBox()).y, pagerTop);
  await nextPage.click();
  await pager.getByText('第 2 / 3 页').waitFor();
  assert.equal(await rows.count(), 10);
  assert.ok((await rows.first().textContent()).includes('听歌记录 11'));
  await nextPage.click();
  await pager.getByText('第 3 / 3 页').waitFor();
  assert.equal(await rows.count(), 1);
  assert.equal(await nextPage.getAttribute('aria-disabled'), 'true');
  await pager.getByRole('button', { name: '上一页' }).click();
  await pager.getByText('第 2 / 3 页').waitFor();
  await historySearch.fill('21');
  await historySearch.press('Enter');
  await rows.filter({ hasText: '听歌记录 21' }).waitFor();
  assert.equal(await rows.count(), 1);
  assert.ok((await rows.first().textContent()).includes('听歌记录 21'));
  await tabs.getByRole('button', { name: '账号', exact: true }).click();
  assert.equal(await mobile.getByLabel('当前密码').count(), 0);
  await mobile.getByRole('button', { name: '设备管理' }).click();
  await mobile.getByText('当前设备', { exact: false }).waitFor();
  await mobile.keyboard.press('Escape');
  assert.ok(await mobile.getByRole('button', { name: '设备管理' }).evaluate(el => el === document.activeElement));
  await mobile.getByRole('button', { name: '聆听资料' }).click();
  await mobile.getByRole('link', { name: '导出记录' }).waitFor();
  await mobile.getByRole('button', { name: '清空记录' }).click();
  await mobile.keyboard.press('Escape');
  await mobile.getByRole('group', { name: '确认删除聆听记录' }).waitFor({ state: 'hidden' });
  await mobile.unroute('**/api/account/listening?**');

  const room = await api(desktop, '/api/rooms', { method: 'POST', data: { name: 'Account QA', password: 'qa-room', visibility: 'unlisted' } });
  assert.ok((await api(mobile, '/api/rooms/mine')).some(item => item.id === room.id && item.owner));
  await api(guest, `/api/rooms/${room.id}/verify`, { method: 'POST', data: { password: 'qa-room' } });
  await api(guest, `/api/rooms/${room.id}`, { method: 'PATCH', data: { name: 'Invalid' }, headers: { 'X-Device-Id': (await api(desktop, account)).account.id }, expect: 401 });
  await api(guest, `${account}/listening`, { expect: 401 });
  if (stageAdmin && legacy) {
    const ticket = await api(desktop, `/api/admin/legacy-rooms/${legacy}/claim`, { method: 'POST', headers: { 'X-Admin-Password': stageAdmin } });
    await api(desktop, `${account}/claim-room`, { method: 'POST', data: { code: ticket.code } });
    assert.ok((await api(mobile, '/api/rooms/mine')).some(item => item.id === legacy && item.owner));
    await api(mobile, `${account}/claim-room`, { method: 'POST', data: { code: ticket.code }, expect: 400 });
  }

  await Promise.all([desktop, mobile].map(async page => {
    await page.goto(new URL('/?room=main', base).href);
    await page.waitForFunction(() => {
      const audio = document.querySelector('audio');
      return audio && !audio.paused && audio.currentTime > 1;
    }, { timeout: 15_000 });
  }));
  await desktop.waitForTimeout(7500);
  await Promise.all([desktop, mobile].map(page => page.evaluate(() => window.dispatchEvent(new Event('pagehide')))));
  let summary;
  for (let attempt = 0; attempt < 12; attempt++) {
    summary = await api(desktop, `${account}/listening?days=0`);
    if (summary.history.length) break;
    await desktop.waitForTimeout(300);
  }
  assert.equal(summary.history.length, 1, JSON.stringify(summary));
  assert.ok(summary.milliseconds >= 5000 && summary.milliseconds < 16_000, JSON.stringify(summary));
  assert.equal((await api(desktop, `${account}/listening/export`)).length, 1);
  await api(desktop, `${account}/listening/${summary.history[0].playback}`, { method: 'DELETE', expect: 204 });
  assert.equal((await api(desktop, `${account}/listening`)).milliseconds, 0);
  await api(desktop, `${account}/devices/${mobileSession}`, { method: 'DELETE', expect: 204 });
  assert.equal((await api(mobile, account)).account, null);
  await api(desktop, `${account}/recover`, { method: 'POST', data: { username, code: recovery, password: nextPassword } });
  await api(guest, `${account}/recover`, { method: 'POST', data: { username, code: recovery, password }, expect: 401 });
  await api(guest, `${account}/login`, { method: 'POST', data: { username, password }, expect: 401 });
  await api(guest, `${account}/login`, { method: 'POST', data: { username, password: nextPassword } });
  await api(guest, `/api/rooms/${room.id}`, { method: 'DELETE', expect: 200 });
  assert.deepEqual(errors, []);
  console.log('PASS account registration, login, persistence, device revocation, room ownership, audio history, deletion and recovery');
} finally {
  await browser.close();
}
