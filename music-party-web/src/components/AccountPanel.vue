<template>
  <dialog ref="dialog" class="account-panel mp-scroll border border-medical-200 bg-surface-1 text-medical-900" aria-labelledby="account-title" @cancel.prevent="close" @close="close">
    <header class="flex items-center justify-between gap-4 border-b border-medical-200 px-4 py-3 sm:px-6">
      <div class="min-w-0">
        <h2 id="account-title" class="truncate text-lg font-bold">{{ account.profile?.name || titles[mode] }}</h2>
        <p v-if="account.profile" class="truncate text-xs text-medical-600">@{{ account.profile.username }}</p>
      </div>
      <button type="button" class="account-button shrink-0" aria-label="关闭账号" @click="close"><X class="h-4 w-4" /></button>
    </header>

    <div class="space-y-4 p-4 sm:p-6">
      <SignalRail v-if="busy || loading" active variant="sweep" />
      <p v-if="error" role="alert" class="border border-danger/40 bg-danger-bg p-3 text-sm text-danger">{{ error }}</p>
      <p v-if="notice" role="status" class="border border-medical-200 p-3 text-sm">{{ notice }}</p>
      <div v-if="recoveryCode" class="space-y-2 border border-accent p-3 text-sm">
        <p>请保存这组一次性恢复码。忘记密码时可用它找回账号。</p>
        <code class="block break-all select-all font-mono">{{ recoveryCode }}</code>
        <button type="button" class="account-button" @click="savedRecovery">已保存</button>
      </div>

      <form v-if="!account.profile" class="grid gap-3" @submit.prevent="signIn">
        <label class="account-label">账号名<input v-model="username" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="32" required /></label>
        <label v-if="mode === 'register'" class="account-label">显示昵称<input v-model="name" autocomplete="nickname" maxlength="32" /></label>
        <label v-if="mode === 'recover'" class="account-label">恢复码<input v-model.trim="code" autocomplete="off" autocapitalize="none" maxlength="32" required /></label>
        <div class="flex items-end gap-2">
          <label class="account-label min-w-0 flex-1">{{ mode === 'login' ? '密码' : '新密码' }}
            <input v-model="password" :type="visiblePassword ? 'text' : 'password'" :autocomplete="mode === 'login' ? 'current-password' : 'new-password'" :minlength="mode === 'login' ? undefined : 15" maxlength="256" required />
          </label>
          <button type="button" class="account-button shrink-0" :aria-pressed="visiblePassword" @click="visiblePassword = !visiblePassword">{{ visiblePassword ? '隐藏密码' : '显示密码' }}</button>
        </div>
        <p v-if="mode !== 'login'" class="text-xs text-medical-600">至少 15 个字，可以用一句容易记住的话。</p>
        <label v-if="mode !== 'recover'" class="flex min-h-11 items-center gap-2 text-sm"><input v-model="remember" type="checkbox" class="accent-accent" />在这台设备保持登录</label>
        <button class="account-button account-primary" :disabled="busy">{{ titles[mode] }}</button>
        <div class="flex flex-wrap gap-2">
          <button v-for="next in alternatives" :key="next" type="button" class="account-button" @click="setMode(next)">{{ titles[next] }}</button>
        </div>
      </form>

      <template v-else>
        <nav class="grid grid-cols-3 gap-1 border-b border-medical-200 pb-2" aria-label="账号设置">
          <button v-for="item in tabs" :key="item.key" type="button" class="account-button" :aria-current="tab === item.key ? 'page' : undefined" @click="tab = item.key">{{ item.label }}</button>
        </nav>

        <div v-if="tab === 'listening'" class="space-y-5">
          <div class="account-period grid grid-cols-4" aria-label="统计范围">
            <button v-for="range in ranges" :key="range.days" type="button" class="account-button account-range" :aria-pressed="days === range.days && !date" @click="days = range.days; date = ''">{{ range.label }}</button>
          </div>
          <div class="border-y border-medical-200">
          <dl v-if="summary" class="account-metrics grid grid-cols-[1.4fr_1fr_1fr] divide-x divide-medical-200">
            <div><dt>聆听时长</dt><dd class="text-accent-text">{{ duration(summary.milliseconds) }}</dd></div>
            <div><dt>有效播放</dt><dd>{{ summary.plays.toLocaleString() }}</dd></div>
            <div><dt>不同歌曲</dt><dd>{{ summary.tracks.toLocaleString() }}</dd></div>
          </dl>
          <div class="flex flex-wrap items-center justify-between gap-x-3 border-t border-medical-200 text-xs text-medical-600">
            <p class="py-2"><span class="mr-1.5 inline-block size-1.5" :class="account.profile.recordingSince ? 'bg-accent' : 'bg-medical-400'"></span>{{ account.profile.recordingSince ? `记录中 · ${dateOnly(account.profile.recordingSince)} 起` : '记录已关闭 · 仅你可见' }}</p>
            <button type="button" class="account-text-button" :disabled="busy" @click="toggleRecording">{{ account.profile.recordingSince ? '暂停记录' : '开启记录' }}</button>
          </div>
          </div>
          <div v-if="trend.length" aria-label="每日聆听时长" class="flex min-w-0 items-end gap-1 border-b border-medical-200 pt-1">
            <button v-for="point in trend" :key="point.day" type="button" class="group flex min-h-14 min-w-0 flex-1 flex-col items-center justify-end" :title="`${point.day} · ${duration(point.ms)}`" :aria-label="`${point.day}，${duration(point.ms)}`" @click="date = point.day">
              <span class="block w-full max-w-5 bg-accent group-hover:bg-accent-hover" :style="{ height: `${Math.max(1, 42 * point.ms / maxTrend)}px` }"></span>
            </button>
          </div>
          <div v-if="summary?.songs.length" class="space-y-2">
            <label class="flex items-center justify-between gap-2 text-sm font-bold">排行榜<select v-model="order" class="account-input"><option value="time">按时长</option><option value="count">按次数</option></select></label>
            <div class="grid gap-3 sm:grid-cols-2">
              <section v-for="rank in ranks" :key="rank.label" class="min-w-0 border-t border-medical-200 py-2">
                <h3 class="text-xs font-bold text-medical-700">{{ rank.label }}</h3>
                <button v-for="(item, index) in rank.rows" :key="index" type="button" class="flex min-h-10 w-full items-center justify-between gap-2 text-left text-sm hover:text-accent-text" @click="queryDraft = item.label; searchHistory()">
                  <span class="truncate">{{ item.label }}</span><span class="shrink-0 font-mono text-xs">{{ order === 'count' ? `${item.count} 次` : duration(item.milliseconds) }}</span>
                </button>
              </section>
            </div>
          </div>
          <section class="space-y-2" aria-labelledby="listening-history">
          <h3 id="listening-history" class="text-sm font-bold">播放记录</h3>
          <form class="flex flex-wrap gap-2" @submit.prevent="searchHistory">
            <div class="flex min-w-0 flex-[1_1_10rem]">
              <input v-model="queryDraft" class="account-input w-full min-w-0" maxlength="100" type="search" placeholder="歌曲或歌手" aria-label="搜索聆听记录" />
              <button class="account-button -ml-px shrink-0" aria-label="搜索"><Search class="size-4" /></button>
            </div>
            <input v-model="date" class="account-input min-w-0" type="date" aria-label="按日期筛选记录" />
            <button v-if="date" type="button" class="account-button" @click="date = ''">清除日期</button>
          </form>
          <p v-if="summary && !history.length" class="py-3 text-sm text-medical-600">{{ query || date ? '没有符合条件的记录。' : account.profile.recordingSince ? '听过的歌曲会出现在这里。' : '开启记录后，听过的歌曲会出现在这里。' }}</p>
          <ul class="divide-y divide-medical-200">
            <li v-for="item in history" :key="item.playback" class="flex min-w-0 items-center gap-1 py-2">
              <div class="min-w-0 flex-1"><div class="truncate text-sm font-bold">{{ item.title }}</div><p class="truncate text-xs text-medical-600">{{ item.artists }} · {{ dateTime(item.at) }} · {{ duration(item.milliseconds) }}</p></div>
              <button v-if="room.entered" type="button" class="account-button shrink-0" :aria-label="`点歌 ${item.title}`" @click="requeue(item)"><ListPlus class="size-4" /></button>
              <button type="button" class="account-button shrink-0" :aria-label="`删除 ${item.title} 的记录`" @click="confirm = item.playback"><Trash2 class="size-4" /></button>
            </li>
          </ul>
          <button v-if="summary?.more" type="button" class="account-button" :disabled="loading" @click="loadHistory(true)">更多记录</button>
          </section>
          <div class="flex flex-wrap justify-between gap-2 border-t border-medical-200">
            <a class="account-text-button" :href="`${listeningPath}/export`" download>导出记录</a>
            <button type="button" class="account-text-button" @click="confirm = 'history'">清空记录</button>
          </div>
        </div>

        <div v-else-if="tab === 'devices'" class="space-y-3">
          <p class="text-sm text-medical-600">每台设备独立登录。关闭另一台设备的会话后，它可以继续以游客身份听歌。</p>
          <ul class="divide-y divide-medical-200">
            <li v-for="device in devices" :key="device.id" class="flex items-center justify-between gap-2 py-2">
              <div class="min-w-0"><p class="truncate text-sm font-bold">{{ device.name }}{{ device.current ? ' · 当前设备' : '' }}</p><p class="text-xs text-medical-600">最近活动 {{ dateTime(device.seen) }}</p></div>
              <button v-if="!device.current" type="button" class="account-button shrink-0" :disabled="busy" @click="revoke(device.id)">退出</button>
            </li>
          </ul>
          <button v-if="devices.some(item => !item.current)" type="button" class="account-button" :disabled="busy" @click="revoke('others')">退出其他设备</button>
        </div>

        <div v-else class="space-y-5">
          <form class="space-y-2" @submit.prevent="rename">
            <label class="account-label">显示昵称<input v-model="name" autocomplete="nickname" maxlength="32" required /></label>
            <button class="account-button" :disabled="busy">保存昵称</button>
          </form>
          <form class="space-y-2 border-t border-medical-200 pt-3" @submit.prevent="changePassword">
            <input type="hidden" autocomplete="username" :value="account.profile.username" />
            <label class="account-label">当前密码<input v-model="current" type="password" autocomplete="current-password" maxlength="256" required /></label>
            <label class="account-label">新密码<input v-model="password" type="password" autocomplete="new-password" minlength="15" maxlength="256" required /></label>
            <button class="account-button" :disabled="busy">更改密码并退出其他设备</button>
          </form>
          <form class="space-y-2 border-t border-medical-200 pt-3" @submit.prevent="claim">
            <label class="account-label">旧房间认领码<input v-model.trim="code" autocomplete="off" autocapitalize="none" maxlength="32" required /></label>
            <p class="text-xs text-medical-600">向站务取得认领码后，房间会出现在「我的房间」。</p>
            <button class="account-button" :disabled="busy">认领房间</button>
          </form>
          <button type="button" class="account-button text-danger" :disabled="busy" @click="revoke('current')">退出登录</button>
        </div>
      </template>

      <div v-if="confirm" class="sticky bottom-0 space-y-2 border border-danger/40 bg-surface-1 p-3 text-sm" role="group" aria-label="确认删除聆听记录">
        <p>{{ confirm === 'history' ? '清空你的全部聆听记录？此操作无法撤销。' : '删除这次聆听记录？相关统计也会更新。' }}</p>
        <div class="flex gap-2"><button type="button" class="account-button" @click="confirm = null">取消</button><button type="button" class="account-button text-danger" :disabled="busy" @click="erase">确认删除</button></div>
      </div>
    </div>
  </dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { ListPlus, Search, Trash2, X } from 'lucide-vue-next';
import client from '../api/client';
import { accountPath, useAccountStore } from '../stores/account';
import { usePlayerStore } from '../stores/player';
import { useRoomStore } from '../stores/room';
import { STORAGE_KEYS } from '../constants/keys';
import SignalRail from './SignalRail.vue';

const account = useAccountStore();
const room = useRoomStore();
const player = usePlayerStore();
const dialog = ref(null);
const mode = ref('login');
const tab = ref('listening');
const error = ref('');
const notice = ref('');
const busy = ref(false);
const loading = ref(false);
const username = ref('');
const name = ref('');
const password = ref('');
const current = ref('');
const code = ref('');
const remember = ref(true);
const visiblePassword = ref(false);
const recoveryCode = ref('');
const summary = ref(null);
const devices = ref([]);
const history = ref([]);
const days = ref(30);
const date = ref('');
const order = ref('time');
const query = ref('');
const queryDraft = ref('');
const confirm = ref(null);
const listeningPath = `${accountPath}/listening`;
const titles = { login: '登录', register: '创建账号', recover: '找回账号' };
const tabs = [{ key: 'listening', label: '我的聆听' }, { key: 'devices', label: '设备' }, { key: 'profile', label: '账号设置' }];
const ranges = [{ days: 1, label: '今天' }, { days: 7, label: '近 7 天' }, { days: 30, label: '近 30 天' }, { days: 0, label: '全部' }];
const alternatives = computed(() => Object.keys(titles).filter(key => key !== mode.value));
const trend = computed(() => Object.entries(summary.value?.days || {}).slice(-30).map(([day, ms]) => ({ day, ms })));
const maxTrend = computed(() => Math.max(1, ...trend.value.map(point => point.ms)));
const ranks = computed(() => [{ label: '歌曲', rows: summary.value.songs }, { label: '歌手', rows: summary.value.artists }]);
const dateOnly = value => new Date(value).toLocaleDateString();
const dateTime = value => new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const duration = ms => {
  const minutes = Math.floor(ms / 60_000);
  if (minutes >= 60) return `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`;
  return minutes ? `${minutes} 分` : `${Math.floor(ms / 1000)} 秒`;
};
let requestId = 0;

function close() {
  account.close();
  if (dialog.value?.open) dialog.value.close();
}

function setMode(next) {
  mode.value = next;
  password.value = '';
  code.value = '';
  visiblePassword.value = false;
  error.value = '';
  if (next === 'register') name.value = localStorage.getItem(STORAGE_KEYS.USERNAME) || '';
}

function message(failure) {
  return failure.response?.data?.message || (failure.response?.status === 401 ? '账号或凭证不正确，或登录已失效。' : '暂时无法完成，请重试。');
}

async function run(action) {
  if (busy.value) return;
  busy.value = true;
  error.value = notice.value = '';
  try { await action(); }
  catch (failure) { error.value = message(failure); }
  finally { busy.value = false; }
}

function signIn() {
  return run(async () => {
    const result = await client.post(`${accountPath}/${mode.value}`, {
      username: username.value, name: name.value, password: password.value, code: code.value, remember: remember.value
    });
    password.value = code.value = '';
    recoveryCode.value = result.recoveryCode || '';
    account.apply(result, true);
    if (!recoveryCode.value) account.continueAction();
  });
}

function savedRecovery() { recoveryCode.value = ''; account.continueAction(); }

async function loadHistory(append = false) {
  const id = ++requestId;
  loading.value = true;
  try {
    const result = await client.get(listeningPath, { params: { days: days.value, date: date.value || undefined,
      query: query.value, order: order.value, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, offset: append ? history.value.length : 0 } });
    if (id !== requestId) return;
    summary.value = result;
    history.value = append ? [...history.value, ...result.history] : result.history;
  } catch (failure) { if (id === requestId) error.value = message(failure); }
  finally { if (id === requestId) loading.value = false; }
}

async function loadDevices() {
  try { devices.value = await client.get(`${accountPath}/devices`); }
  catch (failure) { error.value = message(failure); }
}

function toggleRecording() {
  return run(async () => account.apply(await client.put(`${accountPath}/recording`, { enabled: !account.profile.recordingSince }), true));
}

function searchHistory() {
  if (query.value === queryDraft.value.trim()) loadHistory();
  else query.value = queryDraft.value.trim();
}

function requeue(item) {
  if (player.enqueue(item.source, item.track)) notice.value = '已送出点歌请求。';
}

function revoke(id) {
  return run(async () => {
    await client.delete(`${accountPath}/devices/${encodeURIComponent(id)}`);
    if (id === 'current') { account.apply(null, true); setMode('login'); }
    else await loadDevices();
  });
}

function rename() {
  return run(async () => {
    account.apply(await client.patch(`${accountPath}/profile`, { name: name.value }), true);
    notice.value = '昵称已更新。';
  });
}

function changePassword() {
  return run(async () => {
    account.apply(await client.put(`${accountPath}/password`, { current: current.value, password: password.value }), true);
    current.value = password.value = '';
    notice.value = '密码已更新，其他设备已退出。';
  });
}

function claim() {
  return run(async () => {
    const result = await client.post(`${accountPath}/claim-room`, { code: code.value });
    code.value = '';
    await room.loadRooms();
    notice.value = `已认领「${result.name}」。`;
  });
}

function erase() {
  return run(async () => {
    await client.delete(confirm.value === 'history' ? listeningPath : `${listeningPath}/${encodeURIComponent(confirm.value)}`);
    confirm.value = null;
    await account.refresh();
    await loadHistory();
  });
}

watch(() => account.opened, open => {
  if (open && !dialog.value.open) {
    tab.value = account.initialTab;
    name.value = account.profile?.name || '';
    dialog.value.showModal();
  } else if (!open) {
    if (dialog.value.open) dialog.value.close();
    requestId++;
    loading.value = false;
    password.value = current.value = code.value = error.value = notice.value = '';
    recoveryCode.value = '';
    confirm.value = null;
  }
}, { flush: 'post' });

watch(() => account.profile?.id, () => {
  requestId++;
  summary.value = null;
  history.value = devices.value = [];
  name.value = account.profile?.name || '';
  tab.value = 'listening';
});

watch([() => account.opened, () => account.profile?.id, tab, days, date, query, order], () => {
  if (!account.opened || !account.profile) return;
  if (tab.value === 'listening') loadHistory();
  if (tab.value === 'devices') loadDevices();
});
</script>

<style scoped>
.account-panel {
  width: min(100% - 1.5rem - var(--inset-left) - var(--inset-right), 42rem);
  max-height: calc(100dvh - var(--inset-top) - var(--inset-bottom) - 1.5rem);
  margin-block: auto;
  inset-block: var(--inset-top) var(--inset-bottom);
  overscroll-behavior: contain;
  color-scheme: inherit;
}
.account-panel::backdrop { background: rgb(var(--scrim) / .58); }
.account-label { display: grid; gap: .3rem; font-size: .875rem; font-weight: 600; }
.account-input, .account-label input, .account-button {
  min-height: 2.75rem;
  border: 1px solid rgb(var(--medical-200));
  background: rgb(var(--surface-1));
  padding-inline: .65rem;
  font-size: .875rem;
}
.account-label input { width: 100%; font-size: 1rem; font-weight: 400; }
.account-button { display: inline-flex; align-items: center; justify-content: center; text-align: center; }
.account-range { padding-inline: .2rem; white-space: nowrap; font-size: .75rem; }
.account-period { border: 1px solid rgb(var(--medical-200)); }
.account-period button { border: 0; min-height: 2.75rem; }
.account-period button + button { border-left: 1px solid rgb(var(--medical-200)); }
.account-period button[aria-pressed='true'] { box-shadow: inset 0 -2px rgb(var(--accent)); background: rgb(var(--accent) / .07); }
.account-metrics > div { min-width: 0; padding: .8rem .6rem; }
.account-metrics dt { color: rgb(var(--medical-600)); font-size: .75rem; }
.account-metrics dd { margin: .2rem 0 0; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.15; }
.account-text-button { display: inline-flex; align-items: center; min-height: 2.75rem; font-size: .75rem; color: rgb(var(--medical-700)); }
.account-text-button:hover { color: rgb(var(--accent-text)); }
.account-button:hover { border-color: rgb(var(--accent)); }
.account-button:disabled { opacity: .55; cursor: wait; }
.account-button[aria-current], .account-button[aria-pressed='true'] { border-color: rgb(var(--accent)); color: rgb(var(--accent-text)); }
.account-primary { background: rgb(var(--accent)); color: rgb(var(--accent-fg)); font-weight: 700; }
</style>
