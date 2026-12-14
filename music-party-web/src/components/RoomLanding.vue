<template>
  <div class="min-h-app w-full bg-medical-50 text-medical-900 lg:h-screen lg:min-h-0">
    <div class="lobby-frame mx-auto flex w-full max-w-6xl flex-col px-4 py-8 md:px-8 md:py-12 pt-[max(2rem,var(--inset-top))] pb-[max(2rem,var(--inset-bottom))] lg:h-full lg:min-h-0 lg:py-8">
      <header class="flex items-start justify-between gap-3 border-b border-medical-200 pb-4">
        <div class="min-w-0">
          <div class="flex items-center gap-2.5">
            <div class="mp-mark h-3.5 w-3.5 bg-accent"></div>
            <h1 class="m-0 text-2xl font-bold tracking-tighter md:text-3xl">MUSIC PARTY</h1>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <button type="button" class="flex h-11 w-11 items-center justify-center border border-medical-200 bg-surface-1 text-medical-600 hover:border-accent hover:text-accent-text" aria-label="账号" title="账号" @click="account.open()"><UserRound class="h-4 w-4" aria-hidden="true" /></button>
          <button type="button" class="flex h-11 w-11 items-center justify-center border border-medical-200 bg-surface-1 text-medical-600 hover:border-accent hover:text-accent-text" aria-label="打开菜单" title="更多" aria-haspopup="dialog" aria-controls="lobby-menu" :aria-expanded="menuOpen" @click="more.open($event)"><Ellipsis class="h-5 w-5" aria-hidden="true" /></button>
        </div>
      </header>

      <div v-if="roomStore.error" role="alert" class="mt-4 border border-danger/40 bg-danger-bg px-3 py-2 font-mono text-[11px] text-danger">
        > {{ roomStore.error }}
      </div>

      <div class="mt-6 grid min-h-0 gap-6 lg:flex-1 lg:grid-cols-[1fr_380px]">
        <!-- 房间列表 -->
        <section class="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:pr-1 mp-scroll">
          <div class="mb-3 flex items-center justify-between">
            <h2 class="m-0 text-base font-bold text-medical-900">房间 <span class="ml-1 font-mono text-xs text-accent-text">[{{ roomStore.rooms.length }}]</span></h2>
            <button
                type="button"
                @click="refresh"
                :disabled="roomStore.loading"
                class="flex h-11 w-11 items-center justify-center border border-medical-200 bg-surface-1 text-medical-600 transition-colors hover:border-accent hover:text-accent-text disabled:opacity-50"
                aria-label="刷新房间列表"
            >
              <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': roomStore.loading }" />
            </button>
          </div>

          <SignalRail v-if="roomStore.loading || (busy && !creating && !pendingRoom)" active variant="sweep" />
          <RoomDirectory manage :busy="busy" @select="selectRoom" @edit="openEdit" />
        </section>

        <!-- 创建 / 加入 -->
        <aside class="min-w-0 space-y-5 lg:min-h-0 lg:overflow-y-auto lg:pr-1 mp-scroll">
          <!-- 名字 -->
          <section v-if="!account.profile" class="border border-medical-200 bg-surface-1 p-4">
            <div class="mb-2 flex items-baseline justify-between gap-2">
              <h2 class="m-0 font-mono text-[10px] tracking-[0.18em] text-medical-500">名字</h2>
              <span v-if="hasName" class="font-mono text-[9px] text-accent-text">READY</span>
            </div>
            <div class="flex gap-1.5">
              <input
                  v-model="nameDraft"
                  @keyup.enter="applyName"
                  maxlength="20"
                  placeholder="输入昵称"
                  aria-label="你的名字" @focus="revealOnFocus"
                  class="min-h-11 min-w-0 flex-1 border border-medical-200 bg-medical-50 px-2.5 text-sm font-bold text-medical-900 outline-none placeholder:text-medical-500 focus:border-accent"
              />
              <button
                  type="button"
                  @click="applyName"
                  :disabled="!nameDraft.trim()"
                  class="min-h-11 flex-shrink-0 bg-surface-strong px-3 text-[11px] font-bold text-white transition-colors hover:bg-accent hover:text-accent-fg disabled:opacity-50"
              >保存</button>
            </div>
            <div v-if="nameError" class="mt-1.5 font-mono text-[10px] text-danger">{{ nameError }}</div>
          </section>

          <!-- 创建 -->
          <section class="border border-medical-200 bg-surface-1 p-4">
            <h2 class="m-0 mb-3 font-mono text-[10px] tracking-[0.18em] text-medical-500">创建房间</h2>
            <input
                v-model="createName"
                maxlength="30"
                placeholder="房间名（可留空）"
                aria-label="房间名" @focus="revealOnFocus"
                class="mb-1.5 min-h-11 w-full border border-medical-200 bg-medical-50 px-2.5 text-sm text-medical-900 outline-none placeholder:text-medical-500 focus:border-accent"
            />
            <RoomVisibility v-model="createVisibility" class="mb-2" />
            <input
                v-model="createPassword"
                type="password"
                maxlength="64"
                placeholder="可选：房间密码（至少 4 位）"
                aria-label="房间密码（可选）" @focus="revealOnFocus"
                class="mb-2 min-h-11 w-full border border-medical-200 bg-medical-50 px-2.5 text-sm text-medical-900 outline-none placeholder:text-medical-500 focus:border-accent"
            />
            <button
                type="button"
                @click="createRoom"
                :disabled="busy" :aria-busy="creating"
                class="flex min-h-11 w-full items-center justify-center gap-2 bg-accent px-3 text-xs font-bold text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              <Plus class="h-4 w-4" />
              {{ creating ? '正在创建…' : account.profile ? '创建并进入' : '登录后创建' }}
            </button>
          </section>

          <!-- 加入 -->
          <section class="border border-medical-200 bg-surface-1 p-4">
            <h2 class="m-0 mb-3 text-xs font-bold text-medical-700">用房间码加入</h2>
            <div class="flex gap-1.5">
              <input
                  v-model="joinCode"
                  @keyup.enter="joinByCode"
                  placeholder="房间码，或粘贴邀请链接"
                  aria-label="房间码" @focus="revealOnFocus"
                  class="min-h-11 min-w-0 flex-1 border border-medical-200 bg-medical-50 px-2.5 font-mono text-sm lowercase text-medical-900 outline-none placeholder:text-medical-500 focus:border-accent"
              />
              <button
                  type="button"
                  @click="joinByCode"
                  :disabled="busy || !joinCode.trim()" :aria-busy="busy && !creating && !pendingRoom && !!joinCode.trim()"
                  class="flex min-h-11 flex-shrink-0 items-center gap-1 bg-surface-strong px-3 text-[11px] font-bold text-white transition-colors hover:bg-accent hover:text-accent-fg disabled:opacity-50"
              >进入 <ArrowRight class="h-3.5 w-3.5" /></button>
            </div>
          </section>
        </aside>
      </div>

    </div>

    <NavigationPanel id="lobby-menu" ref="more" @change="menuOpen = $event">
      <template #default="{ choose }">
        <section class="navigation-group" aria-label="设置与帮助">
          <button type="button" class="navigation-row" aria-haspopup="dialog" @click="choose(appearanceStore.open)"><Palette class="h-4 w-4" aria-hidden="true" />外观</button>
          <button type="button" class="navigation-row" aria-haspopup="dialog" @click="choose(() => $emit('open-about'))"><CircleHelp class="h-4 w-4" aria-hidden="true" />使用说明</button>
        </section>
      </template>
    </NavigationPanel>

    <!-- 房主编辑房间 -->
    <Transition name="mp-overlay" @before-leave="disableLeavingPanel">
    <div v-if="editTarget" class="fixed inset-x-0 top-[var(--inset-top)] bottom-[var(--inset-bottom)] z-[150] flex items-center justify-center bg-scrim/80 p-4">
      <div ref="editDialog" @keydown.esc.stop="editTarget = null" role="dialog" aria-modal="true" aria-labelledby="room-edit-title" class="w-[calc(100vw-2rem)] max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto border border-medical-200 bg-surface-1 p-6 shadow-2xl chamfer-br mp-scroll">
        <h2 id="room-edit-title" class="m-0 text-xl font-bold tracking-tighter text-medical-900">ROOM SETTINGS</h2>
        <p class="mb-4 mt-1 font-mono text-[10px] tracking-[0.14em] text-medical-500">{{ editTarget.id }}</p>

        <label class="mb-1 block font-mono text-[10px] tracking-[0.14em] text-medical-500" for="edit-room-name">NAME</label>
        <input id="edit-room-name" v-model="editName" maxlength="30" @focus="revealOnFocus" class="mb-3 min-h-11 w-full border border-medical-200 bg-medical-50 px-2.5 text-sm text-medical-900 outline-none focus:border-accent" />

        <RoomVisibility v-model="editVisibility" class="mb-3" />

        <label class="mb-1 block text-xs text-medical-600" for="edit-room-summon-cooldown">召唤冷却</label>
        <select id="edit-room-summon-cooldown" v-model="editSummonCooldownHours" :disabled="editSaving" @focus="revealOnFocus" class="mb-3 min-h-11 w-full border border-medical-200 bg-medical-50 px-2.5 text-sm text-medical-900 outline-none focus:border-accent disabled:opacity-50">
          <option :value="null">跟随站点默认（{{ editTarget.defaultSummonCooldownHours === 0 ? '无冷却' : `${editTarget.defaultSummonCooldownHours} 小时` }}）</option>
          <option :value="0">0 小时（无冷却）</option>
          <option v-for="hours in 24" :key="hours" :value="hours">{{ hours }} 小时</option>
        </select>

        <label class="mb-1 block font-mono text-[10px] tracking-[0.14em] text-medical-500" for="edit-room-password">
          PASSWORD（{{ editTarget.hasPassword ? '当前已设置' : '当前无密码' }}）
        </label>
        <input id="edit-room-password" v-model="editPassword" type="password" maxlength="64" :disabled="editClearPassword" placeholder="留空则不修改" @focus="revealOnFocus" class="mb-1.5 min-h-11 w-full border border-medical-200 bg-medical-50 px-2.5 text-sm text-medical-900 outline-none focus:border-accent disabled:opacity-50" />
        <label class="mb-3 flex min-h-11 items-center gap-2 text-[11px] text-medical-600">
          <input v-model="editClearPassword" type="checkbox" class="h-4 w-4 accent-[rgb(var(--accent))]" />
          移除房间密码
        </label>

        <div v-if="editError" role="alert" class="mb-3 border border-danger/40 bg-danger-bg px-2 py-1.5 font-mono text-[10px] text-danger">> {{ editError }}</div>
        <div class="flex gap-2">
          <button type="button" @click="editTarget = null" class="min-h-11 flex-1 border border-medical-200 px-3 text-xs font-bold text-medical-600 hover:bg-medical-100">CANCEL</button>
          <button type="button" @click="saveEdit" :disabled="editSaving" :aria-busy="editSaving" class="min-h-11 flex-1 bg-surface-strong px-3 text-xs font-bold text-white hover:bg-accent hover:text-accent-fg disabled:opacity-50">{{ editSaving ? 'SAVING...' : 'SAVE' }}</button>
        </div>
        <div class="mt-4 border-t border-medical-200 pt-1">
          <button type="button" :disabled="editSaving" class="min-h-11 text-xs font-bold text-danger hover:underline disabled:opacity-50" @click="askDelete(editTarget)">关闭房间</button>
        </div>
      </div>
    </div>

    </Transition>
    <!-- 房主关闭房间确认 -->
    <Transition name="mp-overlay" @before-leave="disableLeavingPanel">
    <div v-if="deleteTarget" class="fixed inset-x-0 top-[var(--inset-top)] bottom-[var(--inset-bottom)] z-[150] flex items-center justify-center bg-scrim/80 p-4">
      <div ref="deleteDialog" @keydown.esc.stop="deleteTarget = null" role="dialog" aria-modal="true" aria-labelledby="room-delete-title" class="w-[calc(100vw-2rem)] max-w-sm max-h-full overflow-y-auto border border-medical-200 bg-surface-1 p-6 shadow-2xl chamfer-br">
        <h2 id="room-delete-title" class="m-0 text-xl font-bold tracking-tighter text-medical-900">CLOSE ROOM</h2>
        <p class="mb-3 mt-1 font-mono text-[10px] tracking-[0.14em] text-medical-500">
          {{ deleteTarget.name }} · {{ deleteTarget.id }}
        </p>
        <p class="mb-5 text-xs leading-relaxed text-medical-600">
          房间会被永久关闭，在线成员会收到提示并返回房间选择页。此操作不可撤销。
        </p>
        <div v-if="deleteError" role="alert" class="mb-3 border border-danger/40 bg-danger-bg px-2 py-1.5 font-mono text-[10px] text-danger">
          > {{ deleteError }}
        </div>
        <div class="flex gap-2">
          <button type="button" @click="deleteTarget = null" class="min-h-11 flex-1 border border-medical-200 px-3 text-xs font-bold text-medical-600 hover:bg-medical-100">CANCEL</button>
          <button type="button" @click="confirmDelete" :disabled="deleting" :aria-busy="deleting" class="min-h-11 flex-1 bg-danger px-3 text-xs font-bold text-danger-fg hover:opacity-90 disabled:opacity-50">
            {{ deleting ? 'CLOSING...' : 'CLOSE ROOM' }}
          </button>
        </div>
      </div>
    </div>

    </Transition>
    <!-- 密码弹层 -->
    <Transition name="mp-overlay" @before-leave="disableLeavingPanel">
    <div v-if="pendingRoom" class="fixed inset-x-0 top-[var(--inset-top)] bottom-[var(--inset-bottom)] z-[140] flex items-center justify-center bg-scrim/80 p-4">
      <div ref="passwordDialog" @keydown.esc.stop="cancelPassword" role="dialog" aria-modal="true" aria-labelledby="room-pass-title" class="w-[calc(100vw-2rem)] max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto border border-medical-200 bg-surface-1 p-6 shadow-2xl chamfer-br mp-scroll">
        <h2 id="room-pass-title" class="m-0 text-xl font-bold tracking-tighter text-medical-900">ROOM LOCKED</h2>
        <p class="mb-4 mt-1 font-mono text-[10px] tracking-[0.14em] text-medical-500">
          {{ pendingRoom.name }} · {{ pendingRoom.id }}
        </p>
        <input
            v-model="pendingPassword"
            type="password"
            maxlength="64"
            placeholder="INPUT ROOM PASSWORD"
            aria-label="房间密码" @focus="revealOnFocus"
            @keyup.enter="confirmPassword"
            class="mb-2 min-h-11 w-full border border-medical-200 bg-medical-50 p-3 text-center font-mono text-lg tracking-widest text-medical-900 outline-none placeholder:text-medical-500 focus:border-accent"
        />
        <div v-if="passwordError" role="alert" class="mb-2 font-mono text-[10px] text-danger">> {{ passwordError }}</div>
        <div class="flex gap-2">
          <button type="button" @click="cancelPassword" class="min-h-11 flex-1 border border-medical-200 px-3 text-xs font-bold text-medical-600 hover:bg-medical-100">CANCEL</button>
          <button type="button" @click="confirmPassword" :disabled="busy || !pendingPassword || throttleLeft > 0" :aria-busy="busy" class="min-h-11 flex-1 bg-surface-strong px-3 text-xs font-bold text-white hover:bg-accent hover:text-accent-fg disabled:opacity-50">
            {{ busy ? 'VERIFYING...' : throttleLeft > 0 ? `等待 ${throttleLeft}s` : 'UNLOCK' }}
          </button>
        </div>
      </div>
    </div>
    </Transition>
  </div>
</template>

<style scoped>
.lobby-frame input:not([type="checkbox"]), .lobby-frame select { border-radius: 0; }
.lobby-frame aside button { font-size: 13px; }
.lobby-frame input:focus, .lobby-frame select:focus { box-shadow: 0 0 0 3px rgb(var(--accent) / .16); }
.lobby-frame aside section h2 { font-size:12px; font-weight:700; color:rgb(var(--medical-700)); }
@media (max-width: 359px) { .lobby-frame header h1 { font-size:19px; } }
@media (pointer: coarse), (max-width: 767px) {
  input.text-sm, select.text-sm { font-size: 16px; }
}
</style>

<script setup>
import { disableLeavingPanel } from '../logic/interfaceMotion.js';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { ArrowRight, Plus, RefreshCw, Palette, CircleHelp, UserRound, Ellipsis } from 'lucide-vue-next';
import NavigationPanel from './layout/NavigationPanel.vue';
import { useAccountStore } from '../stores/account';
import { useRoomStore } from '../stores/room';
import { useWallpaperStore } from '../stores/wallpaper.js';
import { useToast } from '../composables/useToast';
import { useFocusTrap } from '../composables/useFocusTrap';
import RoomDirectory from './RoomDirectory.vue';
import SignalRail from './SignalRail.vue';
import RoomVisibility from './RoomVisibility.vue';
import { useUserStore } from '../stores/user';
import { STORAGE_KEYS } from '../constants/keys';
import { revealOnFocus, setPageScrollable } from '../utils/viewport';
import { useAppearanceStore } from '../stores/appearance';

const emit = defineEmits(['enter', 'open-about']);
const account = useAccountStore();
const roomStore = useRoomStore();
const wallpaper = useWallpaperStore();
const userStore = useUserStore();
const appearanceStore = useAppearanceStore();
const more = ref(null);
const menuOpen = ref(false);
defineExpose({ closeNavigation: () => more.value?.close() });
const { info, error: toastError } = useToast();

const profileName = ref(localStorage.getItem(STORAGE_KEYS.USERNAME) || '');
const nameDraft = ref(profileName.value);
const nameError = ref('');
const createName = ref('');
const createPassword = ref('');
const createVisibility = ref('public');
const joinCode = ref('');
const busy = ref(false);
const creating = ref(false);
const pendingRoom = ref(null);
const pendingPassword = ref('');
const passwordError = ref('');
const throttleLeft = ref(0);
let throttleTimer = null;
const deleteTarget = ref(null);
const deleting = ref(false);
const deleteError = ref('');
const editTarget = ref(null);
const editName = ref('');
const editVisibility = ref('public');
const editSummonCooldownHours = ref(null);
const editPassword = ref('');
const editClearPassword = ref(false);
const editSaving = ref(false);
const editError = ref('');
const editDialog = ref(null);
const deleteDialog = ref(null);
const passwordDialog = ref(null);
useFocusTrap(editTarget, editDialog);
useFocusTrap(deleteTarget, deleteDialog);
useFocusTrap(pendingRoom, passwordDialog);

const hasName = computed(() => !!profileName.value && !isGuestName(profileName.value));

// 密码/删除确认弹层打开时锁住背后的 landing 滚动；关闭/进入房间后交回 App 控制
watch([pendingRoom, deleteTarget, editTarget], ([pending, deletingRoom, editingRoom]) => {
  setPageScrollable(!pending && !deletingRoom && !editingRoom && !roomStore.entered);
});

function askDelete(room) {
  editTarget.value = null;
  deleteTarget.value = room;
  deleteError.value = '';
}

function openEdit(room) {
  editTarget.value = room;
  editName.value = room.name;
  editVisibility.value = room.listed ? 'public' : 'unlisted';
  editSummonCooldownHours.value = room.summonCooldownHours ?? null;
  editPassword.value = '';
  editClearPassword.value = false;
  editError.value = '';
}

async function saveEdit() {
  const room = editTarget.value;
  if (!room) return;
  const name = editName.value.trim();
  if (!name) {
    editError.value = '房间名不能为空';
    return;
  }
  editSaving.value = true;
  editError.value = '';
  try {
    const payload = { name, visibility: editVisibility.value };
    if (editSummonCooldownHours.value !== (room.summonCooldownHours ?? null)) {
      payload.summonCooldownHours = editSummonCooldownHours.value;
    }
    if (editClearPassword.value) {
      payload.clearPassword = true;
    } else if (editPassword.value.trim()) {
      payload.password = editPassword.value.trim();
    }
    await roomStore.updateRoom(room.id, payload);
    editTarget.value = null;
    info('房间设置已更新');
  } catch (e) {
    editError.value = e?.response?.data?.message || '保存失败';
    toastError(editError.value);
  } finally {
    editSaving.value = false;
  }
}

async function confirmDelete() {
  const room = deleteTarget.value;
  if (!room) return;
  deleting.value = true;
  deleteError.value = '';
  try {
    await roomStore.deleteRoom(room.id);
    deleteTarget.value = null;
    info('房间已关闭');
  } catch (e) {
    deleteError.value = e?.response?.data?.message || '关闭房间失败';
    toastError(deleteError.value);
  } finally {
    deleting.value = false;
  }
}

function isGuestName(name) {
  const value = (name || '').trim().toLowerCase();
  return !value || value.startsWith('guest') || value.startsWith('游客');
}

function applyName() {
  const name = nameDraft.value.trim();
  if (isGuestName(name)) {
    nameError.value = '不能使用“游客”作为名字';
    return false;
  }
  localStorage.setItem(STORAGE_KEYS.USERNAME, name);
  profileName.value = name;
  userStore.setLocalName(name);
  nameError.value = '';
  return true;
}

async function refresh() {
  await roomStore.loadRooms();
}

function normalizeCode(input) {
  const raw = (input || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, window.location.origin);
    const fromQuery = url.searchParams.get('room');
    if (fromQuery) return fromQuery.trim().toLowerCase();
  } catch { /* 不是 URL，按房间码处理 */ }
  return raw.replace(/\s+/g, '').toLowerCase();
}

async function enterRoom(id, password) {
  busy.value = true;
  roomStore.clearError();
  try {
    await roomStore.enter(id, password);
    pendingRoom.value = null;
    pendingPassword.value = '';
    emit('enter');
  } catch (error) {
    if (error?.room) {
      pendingRoom.value = error.room;
      if (error.code === 'TOO_MANY_ATTEMPTS') {
        startThrottle(Number(error.retryAfter) || 30);
      }
      passwordError.value = error.code === 'INVALID_PASSWORD' ? '密码错误' : '';
    } else if (!roomStore.error) {
      roomStore.error = error?.response?.data?.message || '无法进入房间';
    }
  } finally {
    busy.value = false;
  }
}

async function selectRoom(room) {
  if (room.hasPassword && !roomStore.passwordFor(room.id)) {
    pendingRoom.value = room;
    pendingPassword.value = '';
    passwordError.value = '';
    return;
  }
  await enterRoom(room.id);
}

/** 被限流时倒计时，期间按钮不可按，避免继续撞。 */
function startThrottle(seconds) {
  clearInterval(throttleTimer);
  throttleLeft.value = seconds;
  passwordError.value = `尝试过多，${seconds} 秒后再试`;
  throttleTimer = setInterval(() => {
    throttleLeft.value -= 1;
    if (throttleLeft.value <= 0) {
      clearInterval(throttleTimer);
      throttleLeft.value = 0;
      passwordError.value = '';
    } else {
      passwordError.value = `尝试过多，${throttleLeft.value} 秒后再试`;
    }
  }, 1000);
}

function confirmPassword() {
  if (!pendingRoom.value || !pendingPassword.value || throttleLeft.value > 0) return;
  enterRoom(pendingRoom.value.id, pendingPassword.value);
}

function cancelPassword() {
  clearInterval(throttleTimer);
  throttleLeft.value = 0;
  pendingRoom.value = null;
  pendingPassword.value = '';
  passwordError.value = '';
}

async function createRoom() {
  if (!account.profile) { account.open(createRoom); return; }
  creating.value = true;
  busy.value = true;
  roomStore.clearError();
  try {
    const password = createPassword.value;
    const room = await roomStore.createRoom(createName.value.trim(), password, createVisibility.value);
    createName.value = '';
    createPassword.value = '';
    // 刚设置的密码直接用于首次进入，不要马上再问一遍
    await enterRoom(room.id, password);
  } catch (error) {
    const payload = error?.response?.data;
    if (error.response?.status === 401) {
      await account.refresh().catch(() => {});
      account.open(createRoom);
    } else roomStore.error = payload?.message || '创建房间失败';
  } finally {
    creating.value = false;
    busy.value = false;
  }
}

async function joinByCode() {
  const code = normalizeCode(joinCode.value);
  if (!code) return;
  await enterRoom(code);
}

onUnmounted(() => clearInterval(throttleTimer));

onMounted(async () => {
  await roomStore.loadRooms();
  const query = new URLSearchParams(window.location.search).get('room')?.trim().toLowerCase();
  const previous = wallpaper.fromLauncher ? wallpaper.lastRoom : null;
  const candidate = query || previous?.roomId;
  // A saved code remains available after returning to the room directory.
  if (candidate) joinCode.value = candidate;
  if (candidate && (query || previous?.entered)) await enterRoom(candidate);
});
</script>
