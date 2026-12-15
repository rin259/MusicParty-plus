<!-- src/components/layout/MainLayout.vue -->
<script setup>
import VolumeSlider from '../ui/VolumeSlider.vue';
import { disableLeavingPanel, vChange } from '../../logic/interfaceMotion.js';
import { computed, nextTick, ref, onMounted, onUnmounted, watch } from 'vue';
import { ChevronDown, Search, Users, UserRound, ListMusic, Ellipsis, Maximize2, Volume2, Activity, Share2, MessageSquare, Mail, BellRing, Palette, Image as ImageIcon, CircleHelp, Play, Pause, Lock } from 'lucide-vue-next';
import UserList from '../UserList.vue';
import QueueList from '../QueueList.vue';
import TrackArtwork from '../TrackArtwork.vue';
import SignalRail from '../SignalRail.vue';
import RoomMailDialog from '../RoomMailDialog.vue';
import NavigationPanel from './NavigationPanel.vue';
import { useUserStore } from '../../stores/user';
import { useAccountStore } from '../../stores/account';
import { useUiStore } from '../../stores/ui';
import { usePlayerStore } from '../../stores/player';
import { useRoomStore } from '../../stores/room';
import { useChatStore } from '../../stores/chat';
import { useToast } from '../../composables/useToast';
import { useAdminStore } from '../../stores/admin';
import { roomMailApi } from '../../api/rooms';
import { useAppearanceStore } from '../../stores/appearance';
import { useWallpaperStore } from '../../stores/wallpaper.js';
import { useWallpaperEdges } from '../../composables/useWallpaperEdges.js';
import { useBedsideMode } from '../../composables/useBedsideMode.js';
import { WALLPAPER_EDGES } from '../../logic/wallpaper.js';

const emit = defineEmits(['search', 'switch-room', 'open-about']);

const userStore = useUserStore();
const account = useAccountStore();
const uiStore = useUiStore();
const playerStore = usePlayerStore();
const roomStore = useRoomStore();
const chatStore = useChatStore();
const adminStore = useAdminStore();
const appearanceStore = useAppearanceStore();
const { success } = useToast();
const wallpaper = useWallpaperStore();
const { isBedside, isLandscape, isMobileDevice, exitFullscreen, width } = useBedsideMode();
const showLite = computed(() => uiStore.isLiteMode && !wallpaper.active);
const layout = ref(null);
const more = ref(null);
const invitePanel = ref(null);
const panels = { top: ref(null), right: ref(null), bottom: ref(null), left: ref(null) };
const { top: topPanel, right: rightPanel, bottom: bottomPanel, left: leftPanel } = panels;
const disabledWallpaperEdges = computed(() => (isBedside.value ? ['bottom'] : []));
const isPortrait = computed(() => !isLandscape.value);
const menuOpen = ref(false);
const { shown, settling, handlePointerDown, handlePointerMove, handleClickCapture, leave, focusOut, hideAllNow } = useWallpaperEdges(wallpaper, layout, panels, {
  disabledEdges: disabledWallpaperEdges,
  isPortrait,
  isMobileUa: isMobileDevice,
  pauseAutoLeave: menuOpen
});
const offsets = computed(() => Object.fromEntries(WALLPAPER_EDGES.map(edge => [
  '--wallpaper-' + edge,
  `min(${wallpaper.settings.deadZone.edges[edge]}px, ${edge === 'top' || edge === 'bottom' ? '25dvh' : '25vw'})`
])));
const edgeHidden = edge => wallpaper.active && ((!shown[edge] && !(edge === 'top' && menuOpen.value)) || (edge === 'bottom' && isBedside.value));
const edgeSettling = edge => wallpaper.active && settling[edge];
const portraitSideBlur = computed(() =>
  wallpaper.active && isPortrait.value && width.value < 1280 && (shown.left || shown.right)
);

const mode = computed(() => wallpaper.active ? 'wallpaper' : showLite.value ? 'lite' : 'standard');
const modes = [
  { id: 'standard', label: '标准' },
  { id: 'lite', label: '精简', action: '进入精简模式' },
  { id: 'wallpaper', label: '沉浸', action: '进入壁纸模式' }
];

async function selectMode(next, event) {
  if (next === mode.value) return;
  const wasImmersive = wallpaper.active;
  uiStore.isLiteMode = next === 'lite';
  wallpaper.active = next === 'wallpaper';
  if (wasImmersive) exitFullscreen();
  await nextTick();
  if (event?.detail === 0) {
    const target = wallpaper.active ? layout.value : layout.value?.querySelector('[data-more-trigger]');
    target?.focus({ preventScroll: true });
  }
}

const roomMailEnabled = ref(false);
const mailDialog = ref(null);

watch([() => roomStore.roomId, () => adminStore.showDashboard], async ([id, dashboardOpen], _, onCleanup) => {
  if (dashboardOpen) return;
  let stale = false;
  onCleanup(() => { stale = true; });
  roomMailEnabled.value = false;
  try {
    const { enabled } = await roomMailApi.status(id);
    if (!stale) roomMailEnabled.value = enabled;
  } catch {
    // Email features remain hidden if the server cannot report their availability.
  }
}, { immediate: true });

const switchRoom = () => emit('switch-room');

const inviteLink = computed(() => `${window.location.origin}${window.location.pathname}?room=${roomStore.roomId}`);

const canShare = typeof navigator.share === 'function';
const shareInvite = async () => {
  const title = roomStore.currentName || 'MUSIC PARTY';
  try {
    await navigator.share({ title: `加入「${title}」一起听歌`, text: `房间码 ${roomStore.roomId}`, url: inviteLink.value });
  } catch (e) {
    if (e?.name !== 'AbortError') await copyInvite();
  }
};

const copyInvite = async () => {
  const link = inviteLink.value;
  try {
    await navigator.clipboard.writeText(link);
    invitePanel.value?.close();
    success(`邀请链接已复制 · 房间码 ${roomStore.roomId}`);
  } catch {
    window.prompt('复制邀请链接', link);
  }
};

const closeChat = () => {
  if (chatStore.isOpen) chatStore.toggleChat();
};

onMounted(() => {
  uiStore.fetchConfig();
});


const mobileUserOpen = ref(false);
watch([showLite, width], ([lite, viewportWidth]) => {
  if (lite || viewportWidth >= 1280) {
    mobileQueueOpen.value = mobileUserOpen.value = false;
  }
});

const mobileQueueOpen = computed({
  get: () => uiStore.mobileQueueOpen,
  set: v => { uiStore.mobileQueueOpen = v; },
});

const toggleMobileQueue = () => {
  mobileQueueOpen.value = !mobileQueueOpen.value;
  if(mobileQueueOpen.value) { mobileUserOpen.value = false; closeChat(); }
};

const toggleMobileUser = () => {
  mobileUserOpen.value = !mobileUserOpen.value;
  if(mobileUserOpen.value) { mobileQueueOpen.value = false; closeChat(); }
};

const openMore = (event) => {
  mobileQueueOpen.value = mobileUserOpen.value = false;
  closeChat();
  more.value.open(event);
};

function openInvite(event) {
  if (!more.value.close()) event.currentTarget.focus({ preventScroll: true });
  invitePanel.value.showModal();
}

function openAccount() {
  account.open();
}

function closeNavigation() {
  if (invitePanel.value?.open) { invitePanel.value.close(); return true; }
  if (mailDialog.value?.close()) return true;
  if (more.value?.close()) return true;
  if (!mobileQueueOpen.value && !mobileUserOpen.value) return false;
  mobileQueueOpen.value = mobileUserOpen.value = false;
  return true;
}

defineExpose({ closeNavigation });

watch([menuOpen, mobileQueueOpen, mobileUserOpen], ([menu, queue, users]) => {
  uiStore.mobileOverlayOpen = !!(menu || queue || users);
  if ((queue || users) && wallpaper.active) {
    hideAllNow();
  }
});

onUnmounted(() => {
  uiStore.mobileOverlayOpen = false;
});

watch(() => wallpaper.active, () => {
  closeNavigation();
  closeChat();
});

const handleSearchClick = () => {
  emit('search');
}

</script>

<template>
  <div
      ref="layout"
      v-change.readout="roomStore.roomId"
      class="flex h-full min-h-0 w-full flex-col relative overflow-hidden bg-medical-50"
      :class="{ 'wallpaper-layout': wallpaper.active }"
      :style="wallpaper.active ? offsets : undefined"
      tabindex="-1"
      @pointermove="handlePointerMove"
      @pointerdown.capture="handlePointerDown"
      @click.capture="handleClickCapture"
      @pointerleave="leave"
      @focusout="focusOut"
  >
    <button v-if="wallpaper.active" type="button" class="wallpaper-keyboard-exit" @click="selectMode('standard', $event)">退出壁纸模式</button>
    <!-- 1. 顶部栏 Header -->
    <header
        v-if="!showLite"
        ref="topPanel"
        data-wallpaper-edge="top"
        :class="{ 'wallpaper-edge-hidden': edgeHidden('top'), 'wallpaper-edge-settling': edgeSettling('top') }"
        :inert="edgeHidden('top') || edgeSettling('top')"
        class="min-h-[4.25rem] pt-[0.375rem] pb-[0.375rem] bg-surface-1 border-b border-medical-200 flex justify-between items-center gap-3 px-3 md:px-6 flex-shrink-0 relative z-50">
      <div class="room-header-identity flex min-w-0 items-center gap-2">
        <div class="mp-mark w-2.5 h-2.5 md:w-3 md:h-3 bg-accent flex-shrink-0"></div>
        <span :key="`${roomStore.roomId}:${wallpaper.active}`" aria-hidden="true" class="room-scan"></span>

        <!-- 手机：整个房名就是一个换房按钮，省掉「MP」与额外的切换键 -->
        <button
            cat-type="room-switch"
            aria-haspopup="dialog"
            type="button"
            @click="switchRoom"
            class="sm:hidden flex min-w-0 max-w-[10.5rem] items-center gap-1.5 min-h-11 py-1 text-left"
            :aria-label="`当前房间 ${roomStore.currentName}，点击切换`"
        >
          <span class="truncate font-bold text-sm leading-tight text-medical-900">{{ roomStore.currentName }}</span>
          <ChevronDown class="h-3.5 w-3.5 flex-shrink-0 text-medical-500" aria-hidden="true" />
        </button>

        <!-- sm 起：房名 + 次要动作；站名只在 lg 以上出现 -->
        <div class="hidden sm:flex min-w-0 items-center gap-2 ml-1">
          <h1 class="hidden lg:block font-bold text-xl tracking-tighter text-medical-900 whitespace-nowrap m-0 leading-tight">MUSIC PARTY</h1>
          <button
              aria-haspopup="dialog"
              type="button"
              @click="switchRoom"
              class="flex min-h-11 min-w-0 max-w-[220px] items-center gap-1.5 text-left text-sm font-bold text-medical-700 transition-colors hover:text-accent-text"
              :aria-label="`当前房间 ${roomStore.currentName}，点击切换`"
              :title="`当前房间 ${roomStore.currentName}，点击切换`"
          >
            <span class="truncate">{{ roomStore.currentName }}</span>
            <ChevronDown class="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
          </button>
          <button
              type="button"
              @click="openInvite"
              class="hidden min-h-11 items-center gap-2 px-2 text-xs font-bold text-medical-600 hover:text-accent-text xl:inline-flex"
              aria-haspopup="dialog"
          >
            <Share2 class="h-4 w-4" aria-hidden="true" />邀请
          </button>
        </div>
      </div>

      <div class="room-header-controls flex shrink-0 items-center gap-2">
        <button
            v-if="wallpaper.active"
            type="button"
            @click="selectMode('standard', $event)"
            class="toolbar-icon flex border-accent bg-accent/10 text-accent-text"
            aria-label="退出壁纸模式"
            title="退出壁纸模式"
        >
          <ImageIcon class="h-4 w-4" aria-hidden="true" />
        </button>
        <button
            id="tutorial-chat-mobile"
            type="button"
            @click="chatStore.toggleChat"
            :aria-expanded="chatStore.isOpen"
            class="toolbar-icon relative flex border-medical-200 bg-medical-50"
            :class="[wallpaper.active ? '' : 'md:hidden', chatStore.unreadCount > 0 ? 'border-accent text-accent-text' : 'text-medical-600']"
            aria-label="聊天"
        >
          <MessageSquare class="w-5 h-5" />
          <span
              v-if="chatStore.unreadCount > 0"
              class="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 font-mono text-[9px] font-bold leading-none text-accent-fg shadow-sm"
          >{{ chatStore.unreadCount > 99 ? '99+' : chatStore.unreadCount }}</span>
        </button>
        <button id="tutorial-search" type="button" aria-label="添加歌曲" @click="handleSearchClick" class="flex h-11 items-center justify-center gap-2 border border-accent bg-accent text-sm font-bold text-accent-fg transition-colors hover:bg-accent-hover max-xl:w-11 xl:px-4">
          <Search class="h-4 w-4" aria-hidden="true" />
          <span class="hidden xl:inline">添加歌曲</span>
        </button>
        <button type="button" @click="openAccount" class="toolbar-icon hidden border-medical-200 bg-medical-50 text-medical-600 xl:flex" aria-label="账号" title="账号" aria-haspopup="dialog">
          <UserRound class="h-4 w-4" aria-hidden="true" />
        </button>
        <button
            id="tutorial-more"
            type="button"
            data-more-trigger
            @click="openMore"
            class="toolbar-icon flex border-medical-200 bg-medical-50 text-medical-600"
            :aria-expanded="menuOpen"
            aria-haspopup="dialog"
            aria-controls="mobile-menu"
            aria-label="打开菜单"
            title="更多"
        >
          <Ellipsis class="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </header>

    <NavigationPanel id="mobile-menu" ref="more" @change="menuOpen = $event">
      <template #heading>
        <button v-if="width < 1280 || showLite" type="button" aria-label="账号" aria-haspopup="dialog" class="flex min-h-11 min-w-0 items-center gap-2 px-1 text-sm font-bold hover:text-accent-text" @click="more.close(); openAccount()">
          <UserRound class="h-4 w-4 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ account.profile?.name || '登录' }}</span>
        </button>
        <h2 v-else class="text-sm font-bold">更多</h2>
      </template>
      <template #default="{ choose }">
        <section v-if="width < 1280 || showLite || roomMailEnabled" class="navigation-group" aria-label="这个房间">
          <h3 class="navigation-label">这个房间</h3>
          <button v-if="width < 1280 || showLite" type="button" class="navigation-row" aria-haspopup="dialog" @click="openInvite">
            <Share2 class="h-4 w-4 shrink-0" aria-hidden="true" />邀请 / 房间码
            <span class="ml-auto font-mono text-xs text-medical-600">{{ roomStore.roomId }}</span>
          </button>
          <button v-if="width < 1280 && !showLite" type="button" class="navigation-row" @click="choose(toggleMobileUser)">
            <Users class="h-4 w-4 shrink-0" aria-hidden="true" />在线成员
            <span class="ml-auto font-mono text-xs tabular-nums text-medical-600">{{ userStore.onlineUsers.length }}</span>
          </button>
          <button v-if="width >= 768 && width < 1280 && !showLite" type="button" class="navigation-row" @click="choose(toggleMobileQueue)">
            <ListMusic class="h-4 w-4 shrink-0" aria-hidden="true" />播放队列
            <span class="ml-auto font-mono text-xs tabular-nums text-medical-600">{{ playerStore.queue.length }}</span>
          </button>
          <button v-if="roomMailEnabled" type="button" class="navigation-row" @click="choose(() => mailDialog.open('subscribe'))">
            <Mail class="h-4 w-4 shrink-0" aria-hidden="true" />订阅房间
          </button>
          <button v-if="roomMailEnabled" type="button" class="navigation-row" @click="choose(() => mailDialog.open('summon'))">
            <BellRing class="h-4 w-4 shrink-0" aria-hidden="true" />召唤订阅者
          </button>
        </section>
        <section class="navigation-group" aria-labelledby="playback-view-heading">
          <h3 id="playback-view-heading" class="navigation-label">播放画面</h3>
          <div class="mx-1 mb-2 grid grid-cols-3 divide-x divide-medical-200 border border-medical-200" role="group" aria-labelledby="playback-view-heading">
            <button v-for="item in modes" :key="item.id" type="button" class="view-choice min-h-11 text-xs font-bold" :aria-pressed="mode === item.id" :aria-label="item.action || item.label" @click="choose(() => selectMode(item.id, $event))">{{ item.label }}</button>
          </div>
        </section>
        <section class="navigation-group" aria-label="设置与帮助">
          <button type="button" class="navigation-row" aria-haspopup="dialog" @click="choose(appearanceStore.open)"><Palette class="h-4 w-4" aria-hidden="true" />外观</button>
          <button type="button" class="navigation-row" aria-haspopup="dialog" @click="choose(() => emit('open-about'))"><CircleHelp class="h-4 w-4" aria-hidden="true" />使用说明</button>
        </section>
      </template>
    </NavigationPanel>

    <dialog ref="invitePanel" class="invite-panel border border-medical-200 bg-surface-1 p-4 text-medical-900 shadow-xl" aria-labelledby="invite-title" @keydown.esc.stop>
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0"><h2 id="invite-title" class="text-base font-bold">邀请</h2><p class="truncate text-sm text-medical-600">{{ roomStore.currentName }}</p></div>
        <button type="button" class="min-h-11 px-2 text-xs text-medical-600 hover:text-accent-text" @click="invitePanel.close()">关闭</button>
      </div>
      <div class="my-3 flex items-baseline justify-between gap-2 border-y border-medical-200 py-3">
        <span class="text-sm text-medical-600">房间码</span><code class="select-all font-mono text-sm text-accent-text">{{ roomStore.roomId }}</code>
      </div>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="min-h-11 flex-1 border border-medical-200 px-3 text-sm font-bold hover:border-accent" @click="copyInvite">复制链接</button>
        <button v-if="canShare" type="button" class="min-h-11 flex-1 bg-accent px-3 text-sm font-bold text-accent-fg hover:bg-accent-hover" @click="shareInvite">分享</button>
      </div>
    </dialog>

    <RoomMailDialog
      ref="mailDialog"
      :room-id="roomStore.roomId"
      :room-name="roomStore.currentName"
      :room-password="roomStore.passwordFor(roomStore.roomId)"
    />

    <!-- 2. 主体内容区 -->
    <div v-if="!showLite" class="flex min-h-0 flex-1 overflow-hidden relative">
      <aside ref="leftPanel" data-wallpaper-edge="left" aria-label="在线用户" :class="{ 'wallpaper-edge-hidden': edgeHidden('left'), 'wallpaper-edge-settling': edgeSettling('left') }" :inert="edgeHidden('left') || edgeSettling('left')" class="w-64 bg-medical-50 border-r border-medical-200 hidden xl:block">
        <div class="h-full overflow-y-auto">
          <UserList />
        </div>
      </aside>

      <main class="stage-arrival flex-1 bg-medical-100/30 relative flex flex-col overflow-hidden z-10 min-w-0">
        <slot></slot>
      </main>

      <div
          aria-hidden="true"
          class="wallpaper-stage-scrim"
          :class="{ 'is-active': portraitSideBlur }"
      ></div>

      <aside ref="rightPanel" data-wallpaper-edge="right" aria-label="播放队列" :class="{ 'wallpaper-edge-hidden': edgeHidden('right'), 'wallpaper-edge-settling': edgeSettling('right') }" :inert="edgeHidden('right') || edgeSettling('right')" class="w-80 bg-surface-1 border-l border-medical-200 hidden xl:block overflow-hidden">
        <QueueList />
      </aside>

      <Transition name="slide-fade" @before-leave="disableLeavingPanel">
        <div v-if="mobileQueueOpen" class="xl:hidden absolute inset-0 bg-surface-1 z-30 overflow-y-auto">
          <QueueList dismissible @close="mobileQueueOpen = false" />
        </div>
      </Transition>

      <Transition name="slide-fade" @before-leave="disableLeavingPanel">
        <div v-if="mobileUserOpen" class="xl:hidden absolute inset-0 bg-medical-50 z-30 overflow-y-auto">
          <UserList dismissible @close="mobileUserOpen = false" />
        </div>
      </Transition>
    </div>

    <!-- 3. 精简模式视图 -->
    <div v-else class="relative flex-1 min-h-0 overflow-y-auto bg-medical-50 p-4 md:p-6 mp-scroll">
      <!-- 背景装饰 -->
      <div class="fixed inset-0 z-0 pointer-events-none opacity-40">
        <div class="absolute inset-0 bg-[linear-gradient(rgb(var(--medical-900)/0.04)_1px,transparent_1px),linear-gradient(90deg,rgb(var(--medical-900)/0.04)_1px,transparent_1px)] bg-[size:32px_32px]"></div>
        <div class="absolute top-0 left-0 w-full h-full bg-[repeating-linear-gradient(45deg,transparent,transparent_20px,rgb(var(--medical-900)/0.03)_20px,rgb(var(--medical-900)/0.03)_21px)]"></div>
      </div>

      <div class="lite-arrival relative z-10 mx-auto w-full max-w-lg flex flex-col items-center gap-6 md:gap-10 py-6 pb-[max(1.5rem,var(--inset-bottom))]">
        <!-- 头部状态 (文案简化) -->
        <div class="flex items-center gap-3 text-[11px] text-medical-500 tracking-[0.2em] uppercase font-sans">
          <Activity class="w-3 h-3 text-accent-text animate-pulse" />
          <span class="mp-lock">精简模式</span>
          <SignalRail v-if="playerStore.isLoading || playerStore.isBuffering" active />
        </div>

        <!-- 核心显示卡片 -->
        <div class="w-full bg-surface-1 border border-medical-200 shadow-2xl relative p-8 chamfer-br">
           <!-- 四角修饰 -->
          <div class="absolute top-2 left-2 w-2 h-2 border-t border-l border-medical-300"></div>
          <div class="absolute top-2 right-2 w-2 h-2 border-t border-r border-medical-300"></div>
          <div class="absolute bottom-2 left-2 w-2 h-2 border-b border-l border-medical-300"></div>
          <div class="absolute bottom-2 right-2 w-2 h-2 border-b border-r border-medical-300"></div>

          <div class="flex flex-col md:flex-row items-center gap-8">
            <!-- 封面区 -->
            <div class="relative flex-shrink-0">
               <div class="relative w-24 h-24 border-2 border-medical-100 flex items-center justify-center bg-medical-50 shadow-inner overflow-hidden">
                  <TrackArtwork :src="playerStore.nowPlaying?.music.coverUrl" />
               </div>
               <!-- 状态环 -->
               <div v-if="!playerStore.isPaused" class="absolute -inset-2 border border-accent/20 animate-[spin_8s_linear_infinite] rounded-full border-dashed"></div>
            </div>

            <!-- 歌曲信息区 -->
            <div class="flex-1 min-w-0 flex flex-col items-center md:items-start text-center md:text-left font-sans">
               <span class="text-[11px] font-mono text-accent-text mb-1 tracking-widest uppercase">正在播放</span>
               <h2 class="text-2xl md:text-3xl font-bold text-medical-900 tracking-tighter leading-tight mb-2 line-clamp-2">
                 {{ playerStore.nowPlaying?.music.name || '系统待机' }}
               </h2>
               <div class="flex items-center gap-2 text-sm font-bold text-medical-500">
                 <span class="w-2 h-2 bg-medical-200"></span>
                 {{ playerStore.nowPlaying?.music.artists.join(' / ') || '无内容' }}
               </div>
            </div>
          </div>
        </div>

        <!-- 音量控制 -->
        <div class="w-full max-w-[320px] bg-surface-1 border border-medical-200 p-4 flex flex-col gap-3 shadow-sm">
           <div class="flex justify-between items-center text-[11px] font-mono text-medical-500 uppercase tracking-wider">
              <span>音量</span>
              <span class="text-medical-900 font-bold">{{ Math.round(uiStore.volume * 100) }}%</span>
           </div>
            <div class="flex items-center gap-3">
              <button type="button" class="toolbar-icon flex shrink-0 border-medical-200" :aria-label="playerStore.isPaused ? '播放' : '暂停'" :disabled="playerStore.isPauseLocked && !playerStore.isPaused" @click="playerStore.togglePause">
                <Lock v-if="playerStore.isPauseLocked && !playerStore.isPaused" class="h-4 w-4" aria-hidden="true" />
                <Play v-else-if="playerStore.isPaused" class="h-4 w-4" aria-hidden="true" />
                <Pause v-else class="h-4 w-4" aria-hidden="true" />
              </button>
              <Volume2 class="w-4 h-4 text-medical-500 flex-shrink-0" aria-hidden="true" />
              <div class="flex-1 flex items-center h-11">
                 <VolumeSlider v-model="uiStore.volume" class="w-full" />
              </div>
           </div>
        </div>

        <!-- 主操作：精简模式下也必须能点歌——否则访客的第一任务是隐藏的 -->
        <button
            type="button"
            @click="$emit('search')"
            class="w-full bg-accent text-accent-fg font-bold py-4 flex items-center justify-center gap-3 transition hover:bg-accent-hover active:scale-[0.98] shadow-lg"
        >
          <Search class="w-5 h-5" />
          <span class="text-sm tracking-widest">添加歌曲</span>
        </button>

        <div class="flex w-full items-center gap-2 border-t border-medical-200 pt-2 text-medical-700">
          <button type="button" @click="switchRoom" class="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2 text-left text-sm font-bold hover:text-accent-text" aria-haspopup="dialog" :aria-label="`当前房间 ${roomStore.currentName}，点击切换`">
            <span class="truncate">{{ roomStore.currentName }}</span><ChevronDown class="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
          <button type="button" class="toolbar-icon flex border-medical-200" aria-label="退出精简模式" title="退出精简模式" @click="selectMode('standard', $event)">
            <Maximize2 class="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" class="toolbar-icon flex border-medical-200" data-more-trigger aria-label="打开菜单" title="更多" aria-haspopup="dialog" aria-controls="mobile-menu" :aria-expanded="menuOpen" @click="openMore">
            <Ellipsis class="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>

    <div v-if="!showLite" ref="bottomPanel" data-wallpaper-edge="bottom" :class="{ 'wallpaper-edge-hidden': edgeHidden('bottom'), 'wallpaper-edge-settling': edgeSettling('bottom') }" :inert="edgeHidden('bottom') || edgeSettling('bottom')" class="shrink-0">
      <slot name="player"></slot>
    </div>
  </div>
</template>

<style scoped>
:global(html:has(.wallpaper-layout)) { scrollbar-gutter: auto; }
.wallpaper-layout:focus { outline: none; }
.stage-arrival { animation: stage-restore 390ms var(--mp-settle); }
.wallpaper-layout .stage-arrival { animation: stage-expand 460ms var(--mp-settle); }
@keyframes stage-restore { from { opacity: .45; clip-path: inset(0 12%); } to { clip-path: inset(0); } }
@keyframes stage-expand { from { opacity: .55; clip-path: inset(9% 0); } to { clip-path: inset(0); } }
.lite-arrival > * { animation: deck-arrive 380ms var(--mp-settle) backwards; }
.lite-arrival > :nth-child(2) { animation-delay: 35ms; }
.lite-arrival > :nth-child(3) { animation-delay: 75ms; }
.lite-arrival > :nth-child(n+4) { animation-delay: 105ms; }
@keyframes deck-arrive { from { opacity: 0; translate: 0 24px; scale: .96; } }
:not(.wallpaper-layout) > [data-wallpaper-edge="bottom"] { animation: player-arrive 360ms var(--mp-settle); }
@keyframes player-arrive { from { opacity: .25; translate: 0 18px; } }
.wallpaper-layout [data-wallpaper-edge] {
  position: absolute;
  z-index: 48;
  opacity: 1;
  transition: transform 220ms var(--mp-settle), opacity 170ms var(--mp-blend), visibility 0s;
}
.wallpaper-layout [data-wallpaper-edge="top"],
.wallpaper-layout [data-wallpaper-edge="bottom"] {
  left: var(--wallpaper-left);
  right: var(--wallpaper-right);
  z-index: 50;
  container: wallpaper-bar / inline-size;
}
.wallpaper-layout [data-wallpaper-edge="top"] {
  top: var(--wallpaper-top);
  --edge-x: 0;
  --edge-y: -1;
  flex-wrap: wrap;
  row-gap: .25rem;
}
.wallpaper-layout [data-wallpaper-edge="bottom"] { bottom: var(--wallpaper-bottom); --edge-x: 0; --edge-y: 1; }
.wallpaper-layout aside[data-wallpaper-edge] {
  display: block;
  top: var(--wallpaper-top);
  bottom: var(--wallpaper-bottom);
  max-width: min(72%, calc(100% - var(--wallpaper-left) - var(--wallpaper-right)));
}
.wallpaper-layout [data-wallpaper-edge="left"] { left: var(--wallpaper-left); --edge-x: -1; --edge-y: 0; }
.wallpaper-layout [data-wallpaper-edge="right"] { right: var(--wallpaper-right); --edge-x: 1; --edge-y: 0; overflow: visible; }

/* The bars keep their inset content boxes. Their backgrounds reach the physical edges. */
.wallpaper-layout {
  --wallpaper-fill-top: calc(-1 * var(--wallpaper-top));
  --wallpaper-fill-right: calc(-1 * var(--wallpaper-right));
  --wallpaper-fill-bottom: calc(-1 * var(--wallpaper-bottom));
  --wallpaper-fill-left: calc(-1 * var(--wallpaper-left));
}
.wallpaper-layout [data-wallpaper-edge]::before,
.wallpaper-layout [data-wallpaper-edge="right"] :deep(.queue-list-heading::after) {
  content: "";
  position: absolute;
  z-index: -1;
  background-color: inherit;
  pointer-events: none;
}
.wallpaper-layout [data-wallpaper-edge="top"]::before {
  inset: var(--wallpaper-fill-top) var(--wallpaper-fill-right) -1px var(--wallpaper-fill-left);
  border-bottom: inherit;
}
.wallpaper-layout [data-wallpaper-edge="bottom"] { background-color: rgb(var(--surface-1)); }
.wallpaper-layout [data-wallpaper-edge="bottom"]::before {
  inset: 0 var(--wallpaper-fill-right) var(--wallpaper-fill-bottom) var(--wallpaper-fill-left);
  border-top: 1px solid rgb(var(--medical-200));
}
.wallpaper-layout [data-wallpaper-edge="bottom"] :deep(.player-bar) { box-shadow: none !important; }
.wallpaper-layout [data-wallpaper-edge="left"]::before {
  inset: var(--wallpaper-fill-top) -1px var(--wallpaper-fill-bottom) var(--wallpaper-fill-left);
  border-right: inherit;
}
.wallpaper-layout [data-wallpaper-edge="right"]::before {
  inset: var(--wallpaper-fill-top) var(--wallpaper-fill-right) var(--wallpaper-fill-bottom) -1px;
  border-left: inherit;
}
.wallpaper-layout [data-wallpaper-edge="right"] :deep(.queue-list-heading) {
  position: relative;
  isolation: isolate;
}
.wallpaper-layout [data-wallpaper-edge="right"] :deep(.queue-list-heading::after) {
  inset: var(--wallpaper-fill-top) var(--wallpaper-fill-right) -1px 0;
  border-bottom: inherit;
}
.wallpaper-stage-scrim {
  position: absolute;
  inset: 0;
  z-index: 45;
  pointer-events: none;
  visibility: hidden;
  opacity: 0;
  background: rgb(var(--scrim) / .24);
  -webkit-backdrop-filter: blur(0px);
  backdrop-filter: blur(0px);
  transition: opacity 220ms var(--mp-blend),
    backdrop-filter 220ms var(--mp-blend),
    -webkit-backdrop-filter 220ms var(--mp-blend),
    visibility 0s linear 220ms;
}
.wallpaper-stage-scrim.is-active {
  visibility: visible;
  opacity: 1;
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  transition: opacity 220ms var(--mp-settle),
    backdrop-filter 220ms var(--mp-settle),
    -webkit-backdrop-filter 220ms var(--mp-settle),
    visibility 0s;
}
.wallpaper-layout .wallpaper-edge-settling {
  pointer-events: none;
}
.wallpaper-layout .wallpaper-edge-hidden {
  visibility: hidden;
  pointer-events: none;
  opacity: 0;
  transform: translate(calc(var(--edge-x) * 100%), calc(var(--edge-y) * 100%));
  transition-timing-function: var(--mp-blend), var(--mp-blend), linear;
  transition-delay: 0s, 0s, 220ms;
}
.wallpaper-keyboard-exit {
  position: absolute;
  z-index: 51;
  top: .75rem;
  left: .75rem;
  min-height: 2.75rem;
  padding-inline: .75rem;
  font-weight: 700;
  color: rgb(var(--medical-900));
  background: rgb(var(--surface-1));
}
.wallpaper-keyboard-exit:not(:focus-visible) { clip-path: inset(50%); pointer-events: none; }

.toolbar-icon { @apply h-11 w-11 items-center justify-center border transition-colors hover:border-accent hover:text-accent-text disabled:opacity-50; }
.view-choice:hover { background: rgb(var(--medical-100)); }
.view-choice[aria-pressed='true'] {
  color: rgb(var(--accent-text));
  background: rgb(var(--accent) / .08);
  box-shadow: inset 0 -2px rgb(var(--accent));
}
.invite-panel {
  width: min(24rem, calc(100vw - var(--inset-left) - var(--inset-right) - 1.5rem));
  inset-block: var(--inset-top) var(--inset-bottom);
  max-height: calc(100dvh - var(--inset-top) - var(--inset-bottom) - 1.5rem);
}
.invite-panel::backdrop { background: rgb(var(--scrim) / .44); }
@container wallpaper-bar (max-width: 14rem) {
  .room-header-identity { display: none; }
  .room-header-controls { width: 100%; justify-content: space-between; gap: 0; }
}

.slide-fade-enter-active { transition: transform 280ms var(--mp-settle), opacity 190ms var(--mp-settle); }
.slide-fade-leave-active { transition: opacity 190ms var(--mp-blend); }
.slide-fade-leave-active > * { transition: transform 190ms var(--mp-exit); }
.slide-fade-enter-from, .slide-fade-leave-to > * { transform: translateY(18px); }
.slide-fade-enter-from, .slide-fade-leave-to { opacity: 0; }
</style>
