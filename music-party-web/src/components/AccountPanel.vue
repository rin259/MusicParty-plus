<template>
  <dialog ref="dialog" class="account-panel border border-medical-200 bg-surface-1 text-medical-900" :class="{ 'account-panel-history': showHistory }" aria-labelledby="account-title" @cancel.prevent="backOrClose" @keydown.esc.stop>
    <header class="flex shrink-0 items-center justify-between gap-3 border-b border-medical-200 bg-surface-1 px-3 py-2 sm:px-6 sm:py-3">
      <div class="min-w-0">
        <h2 id="account-title" class="truncate text-lg font-bold">{{ account.profile?.name || titles[mode] }}</h2>
        <p v-if="account.profile" class="truncate text-xs text-medical-600">@{{ account.profile.username }}</p>
      </div>
      <button type="button" class="account-button account-icon shrink-0" aria-label="关闭账号" @click="close"><X class="h-4 w-4" aria-hidden="true" /></button>
    </header>

    <nav v-if="account.profile && !recoveryCode" class="account-tabs shrink-0 border-b border-medical-200" aria-label="账号面板">
      <button v-for="item in tabs" :key="item.key" :ref="el => tabButtons[item.key] = el" type="button" :aria-current="tab === item.key ? 'page' : undefined" @click="selectTab(item.key)">{{ item.label }}</button>
    </nav>

    <div class="account-progress">
      <SignalRail v-if="busy || loading || devicesLoading" active variant="sweep" />
    </div>
    <div ref="body" class="account-body mp-scroll">
      <p v-if="error" role="alert" class="border border-danger/40 bg-danger-bg p-3 text-sm text-danger">{{ error }}</p>
      <p v-if="notice" role="status" class="border border-medical-200 p-3 text-sm">{{ notice }}</p>
      <div v-if="recoveryCode" class="space-y-2 border border-accent p-3 text-sm">
        <p>请保存这组一次性恢复码。忘记密码时可用它找回账号。</p>
        <code class="block break-all select-all font-mono">{{ recoveryCode }}</code>
        <button type="button" class="account-button" @click="savedRecovery">已保存</button>
      </div>

      <form v-else-if="!account.profile" v-change="mode" class="grid gap-3" @submit.prevent="signIn">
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
        <div v-if="tab === 'listening' && !detail" class="mp-content-in space-y-3">
          <div class="account-period" role="group" aria-label="统计范围">
            <button v-for="range in ranges" :key="range.days" type="button" :aria-pressed="days === range.days" @click="setRange(range.days)">{{ range.label }}</button>
          </div>
           <div class="divide-y divide-medical-200 border-y border-medical-200" :aria-busy="loading">
             <dl v-change.readout="summary" class="account-metrics">
               <div><dt>聆听时长</dt><dd class="text-accent-text">{{ summary ? duration(summary.milliseconds) : '—' }}</dd></div>
               <div><dt>有效播放</dt><dd>{{ summary ? summary.plays.toLocaleString() : '—' }}</dd></div>
               <div><dt>不同歌曲</dt><dd>{{ summary ? summary.tracks.toLocaleString() : '—' }}</dd></div>
             </dl>
             <div class="flex flex-wrap items-center justify-between gap-x-3 text-xs text-medical-600">
               <p class="py-1"><span class="mr-1.5 inline-block size-1.5" :class="account.profile.recordingSince ? 'bg-accent' : 'bg-medical-400'" aria-hidden="true"></span>{{ account.profile.recordingSince ? `记录中 · ${dateOnly(account.profile.recordingSince)} 起` : '记录已关闭 · 仅你可见' }}</p>
               <button type="button" class="account-text-button" :disabled="busy" @click="toggleRecording">{{ account.profile.recordingSince ? '暂停记录' : '开启记录' }}</button>
             </div>
           </div>
           <section v-if="trend.length" aria-labelledby="listening-trend" class="min-w-0">
             <h3 id="listening-trend" class="mb-1 text-xs font-medium text-medical-700">每日聆听时长</h3>
             <div class="account-trend border-b border-medical-200" role="group" aria-labelledby="listening-trend">
                <button v-for="point in trend" :key="point.day" type="button" class="group" :title="`${point.day} · ${duration(point.ms)}`" :aria-label="`${point.day}，${duration(point.ms)}`" @click="openHistory({ day: point.day })">
                 <span class="block w-full max-w-5 bg-accent group-hover:bg-accent-hover" :style="{ height: `${Math.max(1, 42 * point.ms / maxTrend)}px` }" aria-hidden="true"></span>
                 <span class="font-mono text-xs tabular-nums" aria-hidden="true">{{ point.day.slice(5) }}</span>
               </button>
             </div>
           </section>
            <button v-if="summary?.songs.length" type="button" class="account-link border-b border-medical-200" data-account-detail="rankings" @click="openDetail('rankings')">
             查看排行榜 <ChevronRight class="size-4" aria-hidden="true" />
           </button>
        </div>

        <div v-else-if="detail === 'rankings'" class="mp-content-in space-y-3">
          <button ref="detailBack" type="button" class="account-text-button gap-2" @click="backFromDetail"><ChevronLeft class="size-4" aria-hidden="true" />返回概览</button>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-bold">排行榜</h3>
            <div class="account-sort">
              <select v-model="order" class="account-input" aria-label="排行榜排序">
                <option value="time">按时长</option>
                <option value="count">按次数</option>
              </select>
              <ChevronDown class="size-4" aria-hidden="true" />
            </div>
          </div>
          <div class="account-period account-rank-kind" role="group" aria-label="排行榜类别">
            <button type="button" :aria-pressed="rankKind === 'songs'" @click="rankKind = 'songs'">歌曲</button>
            <button type="button" :aria-pressed="rankKind === 'artists'" @click="rankKind = 'artists'">歌手</button>
          </div>
          <ul v-change.fade="rankRows" class="divide-y divide-medical-200" :aria-busy="loading">
            <li v-for="(item, index) in rankRows" :key="index">
              <button type="button" class="account-rank-row text-left text-sm hover:text-accent-text" @click="openHistory({ term: item.label })">
                <span class="truncate" :title="item.label">{{ item.label }}</span>
                <span class="break-words text-right font-mono text-xs tabular-nums">{{ appliedOrder === 'count' ? `${item.count.toLocaleString()} 次` : duration(item.milliseconds) }}</span>
              </button>
            </li>
          </ul>
          <p v-if="!rankRows.length && !loading" class="text-sm text-medical-600">这个范围内暂无排行。</p>
        </div>

        <section v-else-if="tab === 'history'" class="account-history mp-content-in" aria-label="播放记录">
          <form class="account-filters" @submit.prevent="searchHistory">
            <div class="grid min-w-0 grid-cols-[minmax(0,1fr)_auto]">
              <input v-model="queryDraft" class="account-input w-full min-w-0" maxlength="100" type="search" placeholder="歌曲或歌手" aria-label="搜索聆听记录" />
              <button class="account-button account-icon" aria-label="搜索"><Search class="size-4" aria-hidden="true" /></button>
            </div>
            <div class="account-sort">
              <select :value="days" class="account-input w-full" aria-label="播放记录范围" @change="setRange(Number($event.target.value))">
                <option v-for="range in ranges" :key="range.days" :value="range.days">{{ range.label }}</option>
              </select>
              <ChevronDown class="size-4" aria-hidden="true" />
            </div>
            <div class="grid min-w-0 grid-cols-[minmax(0,1fr)_auto]">
              <input v-model="date" class="account-input w-full min-w-0" type="date" aria-label="按日期筛选记录" />
              <button v-if="date" type="button" class="account-button account-icon" aria-label="清除日期" title="清除日期" @click="date = ''"><X class="size-4" aria-hidden="true" /></button>
            </div>
          </form>
          <div ref="historyScroll" class="account-history-scroll mp-scroll" tabindex="0" role="region" aria-label="播放记录列表" :aria-busy="loading">
            <p v-if="historyResult && !history.length && !loading" class="py-3 text-sm text-medical-600">{{ query || date ? '没有符合条件的记录。' : account.profile.recordingSince ? '听过的歌曲会出现在这里。' : '开启记录后，听过的歌曲会出现在这里。' }}</p>
            <ul v-change.fade="historyPage" class="divide-y divide-medical-200">
              <li v-for="item in history" :key="item.playback" class="account-history-row py-2">
                <div class="min-w-0">
                  <div class="account-track-title text-sm font-bold" :title="item.title">{{ item.title }}</div>
                  <p v-if="item.artists" class="truncate text-xs text-medical-600" :title="item.artists">{{ item.artists }}</p>
                </div>
                <div class="account-history-actions flex gap-1">
                  <button v-if="room.entered" type="button" class="account-button account-icon" :aria-label="`点歌 ${item.title}`" @click="requeue(item)"><ListPlus class="size-4" aria-hidden="true" /></button>
                  <button type="button" class="account-button account-icon" :aria-label="`删除 ${item.title} 的记录`" @click="confirm = item.playback"><Trash2 class="size-4" aria-hidden="true" /></button>
                </div>
                <p class="account-history-meta flex flex-wrap gap-x-2 text-xs text-medical-600"><time :datetime="new Date(item.at).toISOString()">{{ dateTime(item.at) }}</time><span>{{ duration(item.milliseconds) }}</span></p>
              </li>
            </ul>
          </div>
          <p v-if="historyPageError" role="alert" class="text-xs text-danger">{{ historyPageError }}</p>
          <nav v-if="historyPages > 1" class="account-pagination" aria-label="播放记录分页">
              <button type="button" class="account-button account-icon" aria-label="上一页" title="上一页" :aria-disabled="loading || busy || historyPage <= 1" @click="goToHistoryPage(historyPage - 1)">
                <ChevronLeft class="size-4" aria-hidden="true" />
              </button>
              <span class="text-center text-xs tabular-nums text-medical-700" aria-live="polite">第 {{ historyPage }} / {{ historyPages }} 页</span>
              <button type="button" class="account-button account-icon" aria-label="下一页" title="下一页" :aria-disabled="loading || busy || historyPage >= historyPages" @click="goToHistoryPage(historyPage + 1)">
                <ChevronRight class="size-4" aria-hidden="true" />
              </button>
          </nav>
        </section>
        <div v-else-if="!detail" class="mp-content-in space-y-3">
          <form class="space-y-2" @submit.prevent="rename">
            <label class="account-label">显示昵称<input v-model="name" autocomplete="nickname" maxlength="32" required /></label>
            <button class="account-button" :disabled="busy || !name.trim() || name.trim() === account.profile.name">保存昵称</button>
          </form>
          <div class="divide-y divide-medical-200 border-y border-medical-200">
            <button v-for="item in accountSections" :key="item.key" type="button" class="account-link" :data-account-detail="item.key" @click="openDetail(item.key)">
              {{ item.label }} <ChevronRight class="size-4" aria-hidden="true" />
            </button>
          </div>
          <button type="button" class="account-text-button text-danger" :disabled="busy" @click="revoke('current')">退出登录</button>
        </div>

        <section v-else class="mp-content-in space-y-3" :key="detail" aria-labelledby="account-detail-title">
          <button ref="detailBack" type="button" class="account-text-button gap-2" @click="backFromDetail"><ChevronLeft class="size-4" aria-hidden="true" />返回账号</button>
          <h3 id="account-detail-title" class="text-sm font-bold">{{ detailTitle }}</h3>
          <template v-if="detail === 'devices'">
            <p class="text-sm text-medical-600">每台设备独立登录。关闭另一台设备的会话后，它可以继续以游客身份听歌。</p>
            <ul class="divide-y divide-medical-200" :aria-busy="devicesLoading">
              <li v-for="device in devices" :key="device.id" class="flex items-center justify-between gap-2 py-2">
                <div class="min-w-0"><p class="truncate text-sm font-bold">{{ device.name }}{{ device.current ? ' · 当前设备' : '' }}</p><p class="text-xs text-medical-600">最近活动 {{ dateTime(device.seen) }}</p></div>
                <button v-if="!device.current" type="button" class="account-button shrink-0" :aria-label="`退出设备：${device.name}`" :disabled="busy || devicesLoading" @click="revoke(device.id)">退出</button>
              </li>
            </ul>
            <button v-if="devices.some(item => !item.current)" type="button" class="account-button" :disabled="busy || devicesLoading" @click="revoke('others')">退出其他设备</button>
          </template>
          <form v-else-if="detail === 'password'" class="space-y-2" @submit.prevent="changePassword">
            <input type="hidden" autocomplete="username" :value="account.profile.username" />
            <label class="account-label">当前密码<input v-model="current" type="password" autocomplete="current-password" maxlength="256" required /></label>
            <label class="account-label">新密码<input v-model="password" type="password" autocomplete="new-password" minlength="15" maxlength="256" required /></label>
            <button class="account-button" :disabled="busy">更改密码并退出其他设备</button>
          </form>
          <form v-else-if="detail === 'claim'" class="space-y-2" @submit.prevent="claim">
            <label class="account-label">旧房间认领码<input v-model.trim="code" autocomplete="off" autocapitalize="none" maxlength="32" required /></label>
            <p class="text-xs text-medical-600">向站务取得认领码后，房间会出现在「我的房间」。</p>
            <button class="account-button" :disabled="busy">认领房间</button>
          </form>
          <div v-else class="flex flex-wrap gap-2">
            <a class="account-button" :href="`${listeningPath}/export`" download>导出记录</a>
            <button type="button" class="account-button text-danger" :disabled="busy" @click="confirm = 'history'">清空记录</button>
          </div>
        </section>
      </template>

      <div v-if="confirm" class="space-y-2 border border-danger/40 bg-surface-1 p-3 text-sm" role="group" aria-label="确认删除聆听记录">
        <p>{{ confirm === 'history' ? '清空你的全部聆听记录？此操作无法撤销。' : '删除这次聆听记录？相关统计也会更新。' }}</p>
        <div class="flex flex-wrap gap-2"><button ref="cancelDeletion" type="button" class="account-button" @click="confirm = null">取消</button><button type="button" class="account-button text-danger" :disabled="busy" @click="erase">确认删除</button></div>
      </div>
    </div>
  </dialog>
</template>

<script setup>
import { vChange } from '../logic/interfaceMotion.js';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { ChevronDown, ChevronLeft, ChevronRight, ListPlus, Search, Trash2, X } from 'lucide-vue-next';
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
const body = ref(null);
const mode = ref('login');
const tab = ref('listening');
const tabButtons = {};
const detail = ref('');
const detailBack = ref(null);
const rankKind = ref('songs');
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
const historyResult = ref(null);
const devices = ref([]);
const devicesLoading = ref(false);
const historyPageSize = 10;
const historyPage = ref(1);
const historyPageError = ref('');
const historyScroll = ref(null);
const history = computed(() => historyResult.value?.history ?? []);
const historyPages = computed(() => Math.max(1, Math.ceil((historyResult.value?.historyTotal ?? 0) / historyPageSize)));
const days = ref(30);
const date = ref('');
const order = ref('time');
const appliedOrder = ref('time');
const query = ref('');
const queryDraft = ref('');
const confirm = ref(null);
const cancelDeletion = ref(null);
const listeningPath = `${accountPath}/listening`;
const titles = { login: '登录', register: '创建账号', recover: '找回账号' };
const tabs = [{ key: 'listening', label: '概览' }, { key: 'history', label: '播放记录' }, { key: 'profile', label: '账号' }];
const accountSections = [{ key: 'devices', label: '设备管理' }, { key: 'password', label: '修改密码' },
  { key: 'claim', label: '旧房间认领' }, { key: 'data', label: '聆听资料' }];
const detailTitle = computed(() => accountSections.find(item => item.key === detail.value)?.label);
const showHistory = computed(() => Boolean(account.profile && !recoveryCode.value && tab.value === 'history'));
const reading = computed(() => account.opened && account.profile && !recoveryCode.value ? tab.value : '');
const ranges = [{ days: 1, label: '今天' }, { days: 7, label: '近 7 天' }, { days: 30, label: '近 30 天' }, { days: 0, label: '全部' }];
const alternatives = computed(() => Object.keys(titles).filter(key => key !== mode.value));
const trend = computed(() => Object.entries(summary.value?.days || {}).slice(-30).map(([day, ms]) => ({ day, ms })));
const maxTrend = computed(() => Math.max(1, ...trend.value.map(point => point.ms)));
const rankRows = computed(() => summary.value?.[rankKind.value] ?? []);
const dateOnly = value => new Date(value).toLocaleDateString();
const dateTime = value => new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const duration = ms => {
  const minutes = Math.floor(ms / 60_000);
  if (minutes >= 60) return `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`;
  return minutes ? `${minutes} 分` : `${Math.floor(ms / 1000)} 秒`;
};
let requestId = 0;
let historyRequest;
let deletionTrigger;

watch(confirm, (value) => {
  if (value) {
    deletionTrigger = document.activeElement;
    cancelDeletion.value?.focus();
  } else if (dialog.value?.open && deletionTrigger?.isConnected) {
    deletionTrigger.focus({ preventScroll: true });
  }
}, { flush: 'post' });

function close() {
  account.close();
  if (dialog.value?.open) dialog.value.close();
}

function resetBodyScroll() {
  if (body.value) body.value.scrollTop = 0;
}

function resetHistoryScroll() {
  if (historyScroll.value) historyScroll.value.scrollTop = 0;
}

function clearDetail() {
  detail.value = '';
  current.value = password.value = code.value = '';
  error.value = notice.value = '';
  confirm.value = null;
}

function selectTab(next) {
  if (next === tab.value && !detail.value) return;
  clearDetail();
  tab.value = next;
  resetBodyScroll();
}

async function openDetail(next) {
  clearDetail();
  detail.value = next;
  resetBodyScroll();
  await nextTick();
  detailBack.value?.focus({ preventScroll: true });
}

async function backFromDetail() {
  const previous = detail.value;
  clearDetail();
  resetBodyScroll();
  await nextTick();
  (body.value?.querySelector(`[data-account-detail="${previous}"]`) ?? tabButtons[tab.value])?.focus();
}

function backOrClose() {
  if (confirm.value) confirm.value = null;
  else if (detail.value) backFromDetail();
  else close();
}
defineExpose({ backOrClose });

function setRange(range) {
  days.value = range;
  date.value = '';
}

async function openHistory({ day = '', term = '' }) {
  date.value = day;
  query.value = queryDraft.value = term;
  selectTab('history');
  await nextTick();
  tabButtons.history?.focus({ preventScroll: true });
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

async function loadHistory(page = 1, preserveOnError = false) {
  historyRequest?.abort();
  const controller = new AbortController();
  historyRequest = controller;
  const id = ++requestId;
  loading.value = true;
  error.value = '';
  historyPageError.value = '';
  try {
    const params = { days: days.value, date: date.value || undefined, query: query.value,
      order: order.value, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, limit: historyPageSize };
    while (true) {
      const result = await client.get(listeningPath, { signal: controller.signal,
        params: { ...params, offset: (page - 1) * historyPageSize } });
      if (id !== requestId) return false;
      const lastPage = Math.max(1, Math.ceil((result.historyTotal ?? result.history.length) / historyPageSize));
      if (page <= lastPage) {
        historyResult.value = result;
        historyPage.value = page;
        return true;
      }
      // The last page may disappear after a deletion on this or another device.
      page = lastPage;
    }
  } catch (failure) {
    if (id !== requestId || controller.signal.aborted) return false;
    if (preserveOnError) {
      historyPageError.value = `无法切换播放记录，${message(failure)}`;
    } else {
      historyResult.value = null;
      historyPage.value = 1;
      error.value = message(failure);
    }
    return false;
  }
  finally { if (id === requestId) loading.value = false; }
}

function stopListeningRequest() {
  requestId++;
  historyRequest?.abort();
  loading.value = false;
}

async function loadOverview() {
  stopListeningRequest();
  const controller = new AbortController();
  historyRequest = controller;
  const id = requestId;
  const requestedOrder = order.value;
  loading.value = true;
  error.value = '';
  try {
    const result = await client.get(listeningPath, { signal: controller.signal, params: { days: days.value,
      order: requestedOrder, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, limit: 1 } });
    if (id !== requestId) return;
    summary.value = result;
    appliedOrder.value = requestedOrder;
  } catch (failure) {
    if (id === requestId) {
      summary.value = null;
      error.value = message(failure);
    }
  } finally {
    if (id === requestId) loading.value = false;
  }
}

async function goToHistoryPage(page) {
  if (loading.value || busy.value || page < 1 || page > historyPages.value) return;
  if (!await loadHistory(page, true)) return;
  resetHistoryScroll();
}

async function loadDevices(signal) {
  const session = account.sessionId;
  try {
    const result = await client.get(`${accountPath}/devices`, { signal });
    if (account.opened && account.sessionId === session && detail.value === 'devices' && !signal?.aborted) devices.value = result;
  } catch (failure) {
    if (account.opened && account.sessionId === session && detail.value === 'devices' && !signal?.aborted) error.value = message(failure);
  }
}

function toggleRecording() {
  return run(async () => account.apply(await client.put(`${accountPath}/recording`, { enabled: !account.profile.recordingSince }), true));
}

function searchHistory() {
  const term = queryDraft.value.trim();
  if (query.value !== term) query.value = term;
  else {
    resetHistoryScroll();
    loadHistory();
  }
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
    const session = account.sessionId;
    const clearAll = confirm.value === 'history';
    await client.delete(clearAll ? listeningPath : `${listeningPath}/${encodeURIComponent(confirm.value)}`);
    confirm.value = null;
    await account.refresh();
    if (account.sessionId !== session) return;
    summary.value = null;
    if (reading.value === 'listening') await loadOverview();
    if (reading.value === 'history' && await loadHistory(clearAll ? 1 : historyPage.value)) {
      await nextTick();
      if (!dialog.value?.contains(document.activeElement)) historyScroll.value?.focus({ preventScroll: true });
    }
    if (reading.value !== 'history') historyResult.value = null;
  });
}

watch(() => account.opened, open => {
  if (open && !dialog.value.open) {
    tab.value = account.initialTab;
    name.value = account.profile?.name || '';
    dialog.value.showModal();
    resetBodyScroll();
  } else if (!open) {
    if (dialog.value.open) dialog.value.close();
    stopListeningRequest();
    clearDetail();
    recoveryCode.value = '';
    visiblePassword.value = false;
  }
}, { flush: 'post' });

watch(() => account.profile?.id, () => {
  stopListeningRequest();
  clearDetail();
  summary.value = null;
  historyResult.value = null;
  devices.value = [];
  historyPage.value = 1;
  name.value = account.profile?.name || '';
  tab.value = account.opened ? account.initialTab : 'listening';
  days.value = 30;
  date.value = query.value = queryDraft.value = '';
  order.value = 'time';
});

watch([reading, () => account.profile?.id, days, order,
  () => showHistory.value ? date.value : '', () => showHistory.value ? query.value : ''], ([view]) => {
  if (view === 'listening') loadOverview();
  else if (view === 'history') {
    historyResult.value = null;
    historyPage.value = 1;
    resetHistoryScroll();
    loadHistory();
  } else stopListeningRequest();
});
watch([reading, detail, () => account.sessionId], async ([view, section], _, onCleanup) => {
  if (view !== 'profile' || section !== 'devices') return;
  const controller = new AbortController();
  onCleanup(() => {
    controller.abort();
    devicesLoading.value = false;
  });
  devicesLoading.value = true;
  await loadDevices(controller.signal);
  if (!controller.signal.aborted) devicesLoading.value = false;
});
onBeforeUnmount(() => historyRequest?.abort());
</script>

<style scoped>
.account-panel {
  width: min(100% - 1.5rem - var(--inset-left) - var(--inset-right), 42rem);
  max-height: calc(100dvh - var(--inset-top) - var(--inset-bottom) - 1.5rem);
  margin-block: auto;
  inset-block: var(--inset-top) var(--inset-bottom);
  inset-inline: var(--inset-left) var(--inset-right);
  overflow: hidden;
  color-scheme: inherit;
}
.account-panel[open] { display: flex; flex-direction: column; }
.account-panel-history { height: min(42rem, calc(100dvh - var(--inset-top) - var(--inset-bottom) - 1.5rem)); }
.account-body {
  container: account-body / inline-size;
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: .75rem;
  min-height: 0;
  overflow: auto;
  padding: .75rem;
}
.account-body > :not(.account-history) { flex-shrink: 0; }
.account-progress { position: relative; z-index: 1; flex: 0 0 0; }
.account-panel::backdrop { background: rgb(var(--scrim) / .58); }
@media (min-width: 640px) { .account-body { padding: 1.25rem 1.5rem; } }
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
.account-icon { width: 2.75rem; padding: 0; }
.account-filters .account-icon { border-inline-start: 0; }
.account-period, .account-tabs { display: grid; }
.account-tabs { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.account-period { grid-template-columns: repeat(4, minmax(0, 1fr)); border: 1px solid rgb(var(--medical-200)); }
.account-period button, .account-tabs button {
  position: relative;
  min-height: 2.75rem;
  padding: .35rem .15rem;
  font-size: .8125rem;
  line-height: 1.25;
  overflow-wrap: anywhere;
}
.account-period button { font-size: .75rem; font-variant-numeric: tabular-nums; }
.account-period button + button { border-inline-start: 1px solid rgb(var(--medical-200)); }
.account-period button:hover, .account-tabs button:hover, .account-trend button:hover, .account-link:hover { background: rgb(var(--medical-100)); }
.account-period button[aria-pressed='true'], .account-tabs button[aria-current] {
  color: rgb(var(--accent-text));
  background: rgb(var(--accent) / .05);
}
.account-period button::after, .account-tabs button::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  border-bottom: 2px solid currentColor;
  transform: scaleX(0);
  opacity: 0;
  transition: transform 190ms var(--mp-settle), opacity 125ms var(--mp-blend);
  pointer-events: none;
}
.account-period button[aria-pressed='true']::after, .account-tabs button[aria-current]::after {
  transform: scaleX(1);
  opacity: 1;
}
.account-body > [role='group'], .account-history-row, .account-trend button { animation: mp-panel-in 195ms var(--mp-settle); }
.account-panel :is(button, a, input, select):focus-visible { outline-offset: -3px; }
.account-panel :is(.account-period, .account-tabs) button:focus-visible { outline-offset: -5px; }
.account-metrics { display: grid; }
.account-metrics > div { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.65fr); align-items: baseline; gap: .5rem; min-width: 0; padding: .55rem .1rem; }
.account-metrics > div + div { border-block-start: 1px solid rgb(var(--medical-200)); }
.account-metrics dt { color: rgb(var(--medical-600)); font-size: .75rem; }
.account-metrics dd { margin: 0; text-align: end; overflow-wrap: anywhere; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.25; }
.account-trend { display: flex; overflow-x: auto; overscroll-behavior-inline: contain; scroll-snap-type: x proximity; }
.account-trend button { display: flex; flex: 1 0 max(2.75rem, 20%); scroll-snap-align: start; flex-direction: column; align-items: center; justify-content: end; gap: .25rem; min-height: 4.25rem; padding: .3rem .2rem; }
@container account-body (min-width: 19.5rem) { .account-trend button { flex-basis: calc(100% / 7); } }
@container account-body (min-width: 28rem) { .account-trend button { flex-basis: 10%; } }
.account-history { display: flex; flex: 1 1 auto; flex-direction: column; gap: .5rem; min-height: 0; }
.account-history > :not(.account-history-scroll) { flex-shrink: 0; }
.account-history-scroll { flex: 1 1 auto; min-height: 48px; overflow: auto; }
.account-history-scroll:focus-visible { outline-offset: -2px; }
.account-history :is(.account-input, .account-icon) { min-height: 44px; }
.account-history .account-icon { width: 44px; }
.account-filters { display: grid; grid-template-columns: minmax(0, .8fr) minmax(0, 1.2fr); gap: .5rem; }
.account-filters > :first-child { grid-column: 1 / -1; }
.account-link { display: flex; align-items: center; justify-content: space-between; gap: .5rem; min-height: 2.75rem; width: 100%; padding-inline: .25rem; text-align: start; font-size: .875rem; }
.account-link svg { flex-shrink: 0; color: rgb(var(--medical-600)); }
.account-period.account-rank-kind { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.account-sort { position: relative; max-inline-size: 100%; }
.account-sort select { appearance: none; max-inline-size: 100%; padding-inline-end: 2.25rem; }
.account-sort svg { position: absolute; inset-inline-end: .65rem; top: 50%; transform: translateY(-50%); pointer-events: none; }
.account-pagination { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: .5rem; border-block-start: 1px solid rgb(var(--medical-200)); padding-block-start: .5rem; }
.account-pagination [aria-disabled='true'] { opacity: .55; cursor: default; }
.account-rank-row { display: grid; grid-template-columns: minmax(0, 1fr) fit-content(50%); align-items: center; width: 100%; min-height: 2.75rem; gap: .5rem; }
.account-history-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: .375rem; row-gap: .25rem; }
.account-history-actions { grid-column: 2; grid-row: 1 / span 2; }
.account-track-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.account-history-meta { min-width: 0; overflow-wrap: anywhere; }
@container account-body (max-width: 12rem) {
  .account-period { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .account-period button:nth-child(3) { border-inline-start: 0; }
  .account-period button:nth-child(n+3) { border-block-start: 1px solid rgb(var(--medical-200)); }
  .account-history, .account-filters { gap: 8px; }
  .account-filters { grid-template-columns: minmax(0, 1fr); }
  .account-history .account-pagination { padding-block-start: 8px; }
}
@container account-body (min-width: 23rem) {
  .account-metrics { grid-template-columns: minmax(0, 1.4fr) repeat(2, minmax(0, 1fr)); }
  .account-metrics > div { display: block; padding: .75rem .6rem; }
  .account-metrics > div + div { border-block-start: 0; border-inline-start: 1px solid rgb(var(--medical-200)); }
  .account-metrics dd { margin-top: .2rem; text-align: start; }
  .account-filters { grid-template-columns: minmax(0, 1fr) minmax(6rem, auto) minmax(9.25rem, auto); }
  .account-filters > :first-child { grid-column: auto; }
}
.account-text-button { display: inline-flex; align-items: center; min-height: 2.75rem; font-size: .75rem; color: rgb(var(--medical-700)); }
.account-text-button:hover { color: rgb(var(--accent-text)); }
.account-button:hover { border-color: rgb(var(--accent)); }
.account-button:disabled { opacity: .55; cursor: wait; }
.account-button[aria-current], .account-button[aria-pressed='true'] { border-color: rgb(var(--accent)); color: rgb(var(--accent-text)); }
.account-primary { background: rgb(var(--accent)); color: rgb(var(--accent-fg)); font-weight: 700; }
</style>
