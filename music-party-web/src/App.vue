<!-- src/App.vue -->
<template>
  <!-- 全局 Toast 挂载点 -->
  <ToastNotification />
  <ThemeSettings />

  <RoomMailLink
      v-if="emailAction === 'confirm' || emailAction === 'unsubscribe'"
      :action="emailAction"
      :room="emailLink.get('room') || ''"
      :token="emailLink.get('token') || ''"
  />
  <div
      v-else
      class="w-full font-sans transition-colors duration-500"
      :class="roomStore.entered ? 'h-app overflow-hidden' : 'min-h-app overflow-x-hidden'"
  >
    <!-- 0. 房间选择 / 创建（landing） -->
    <!-- Keep the same media element/context across room switches, and capture
         the landing-page join gesture before its asynchronous room request. -->
    <AudioEngine />
    <AccountPanel ref="accountPanel" />
    <AboutPage :open="showAbout" :in-room="roomStore.entered" @close="showAbout = false" @tutorial="replayFromGuide" @closed="onGuideClosed" />
    <RoomLanding v-if="!roomStore.entered" ref="landing" @open-about="showAbout = true" />

    <template v-else>
      <!-- 断线提示：只改播放条标题的话，壁纸/精简模式下根本看不见 -->
      <ConnectionBanner />

      <!-- 自动播放被浏览器拦截时，必须在真实点击手势里重新 play()；放这里以便精简模式也能看到 -->
      <button
          v-if="player.audioBlocked && (uiStore.isLiteMode || wallpaper.active || !hasStarted || !portraitScreen)"
          type="button"
          @click="resumeAudio"
          class="fixed left-1/2 z-[75] flex min-h-11 -translate-x-1/2 items-center gap-2 border border-accent bg-accent px-4 font-mono text-[11px] font-bold text-accent-fg shadow-2xl"
          :class="uiStore.isLiteMode
              ? 'bottom-[max(1.5rem,var(--inset-bottom))]'
              : 'bottom-[calc(var(--inset-bottom)+7.5rem)] md:bottom-28'"
          aria-label="点击开启声音"
      >
        <VolumeX class="h-4 w-4" />
        点击开启声音
      </button>

      <!-- 主界面 -->
      <MainLayout v-if="hasStarted" ref="roomLayout" @search="handleSearchClick" @switch-room="showRoomSwitcher = true" @open-about="showAbout = true">
        <CenterConsole @search="handleSearchClick" @resume-audio="resumeAudio" />
        <template #player>
          <PlayerControl />
        </template>
      </MainLayout>
      <RoomSwitchDialog v-if="showRoomSwitcher" @close="showRoomSwitcher = false" />

      <!-- 全局弹窗 -->
      <SearchModal :isOpen="showSearch" @close="showSearch = false" />
      <NamePromptModal />
      <ChatOverlay v-if="hasStarted && (!uiStore.isLiteMode || wallpaper.active)" />
      <TutorialOverlay v-if="hasStarted && !uiStore.isLiteMode && !wallpaper.active" ref="tutorialRef" />
      <AdminAuthModal />
      <AdminDashboard />
    </template>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref, watch, nextTick } from 'vue';
import { VolumeX } from 'lucide-vue-next';
import { useEventListener, useMediaQuery } from '@vueuse/core';
import { acknowledgeAction } from './logic/interfaceMotion.js';
import { usePlayerStore } from './stores/player';
import { useUserStore } from './stores/user';
import { useUiStore } from './stores/ui';
import { useAdminStore } from './stores/admin';
import { useChatStore } from './stores/chat';
import { useRoomStore } from './stores/room';
import { useWallpaperStore } from './stores/wallpaper.js';
import { useAccountStore } from './stores/account';
import AccountPanel from './components/AccountPanel.vue';
import AboutPage from './components/AboutPage.vue';
import ConnectionBanner from './components/ConnectionBanner.vue';
import { setPageScrollable } from './utils/viewport';

// Components
import MainLayout from './components/layout/MainLayout.vue';
import CenterConsole from './components/CenterConsole.vue';
import PlayerControl from './components/PlayerControl.vue';
import AudioEngine from './components/AudioEngine.vue';
import RoomLanding from './components/RoomLanding.vue';
import RoomSwitchDialog from './components/RoomSwitchDialog.vue';
import SearchModal from './components/SearchModal.vue';
import NamePromptModal from './components/NamePromptModal.vue';
import ChatOverlay from './components/ChatOverlay.vue';
import ToastNotification from './components/ToastNotification.vue';
import TutorialOverlay from './components/TutorialOverlay.vue';
import AdminAuthModal from './components/AdminAuthModal.vue';
import AdminDashboard from './components/AdminDashboard.vue';
import ThemeSettings from './components/ThemeSettings.vue';
import { useAppearanceStore } from './stores/appearance';
import RoomMailLink from './components/RoomMailLink.vue';
import { installAndroidShellSync, syncAndroidImmersive, syncAndroidSystemBars } from './logic/androidShell.js';

const emailLink = new URLSearchParams(window.location.hash.slice(1));
const emailAction = emailLink.get('roomSubscription');
const player = usePlayerStore();
const userStore = useUserStore();
const uiStore = useUiStore();
const adminStore = useAdminStore();
const hasStarted = ref(false);
const showSearch = ref(false);
const showRoomSwitcher = ref(false);
const showAbout = ref(false);
const tutorialRef = ref(null);
const landing = ref(null);
const roomLayout = ref(null);
const chatStore = useChatStore();
const roomStore = useRoomStore();
const appearanceStore = useAppearanceStore();
const wallpaper = useWallpaperStore();
const account = useAccountStore();
const accountPanel = ref(null);
useEventListener(document, 'click', acknowledgeAction, { capture: true });
const refreshAccount = () => account.refresh().catch(() => {});
onMounted(refreshAccount);
useEventListener(window, 'pageshow', refreshAccount);
useEventListener(window, 'focus', refreshAccount);
useEventListener(window, 'storage', event => {
  if (event.key === 'mp_account_changed') refreshAccount();
});
watch(() => [account.sessionId, account.profile?.name], ([session, name], [previous, oldName]) => {
  if (session === previous && name === oldName) return;
  if (roomStore.entered) player.refreshIdentity();
  else roomStore.loadRooms();
});
const disposeAndroidShell = installAndroidShellSync();
let lastMonetCover = null;
watch(
  [() => uiStore.appearanceSource, () => player.nowPlaying?.music?.coverUrl],
  async ([source, cover], [oldSource, oldCover], onCleanup) => {
    if (source !== 'monet') {
      lastMonetCover = null;
      uiStore.setMonetAccent(null);
      return;
    }
    if (!cover) {
      lastMonetCover = null;
      uiStore.setMonetAccent(null);
      return;
    }
    // Cover URL unchanged (e.g. state sync on like, progress, or vote): keep active palette seamlessly
    if (cover === lastMonetCover && oldSource === source) return;

    const controller = new AbortController();
    onCleanup(() => controller.abort());
    // Never flash to null while extracting: keep previous accent until new one is ready
    try {
      const { extractCoverColor } = await import('./logic/monet.js');
      if (controller.signal.aborted) return;
      const color = await extractCoverColor(cover, { signal: controller.signal });
      if (!controller.signal.aborted) {
        lastMonetCover = cover;
        uiStore.setMonetAccent(color);
      }
    } catch {
      if (!controller.signal.aborted) {
        lastMonetCover = cover;
        uiStore.setMonetAccent(null);
      }
    }
  },
  { immediate: true }
);

// landing 用文档级滚动（body 默认 overflow:hidden 会裁掉长页面）；
// 进入房间后恢复锁定，避免主界面被页面滚动带着跑。
const syncPageScroll = () => {
  setPageScrollable(!roomStore.entered);
};
watch(
  () => Boolean(wallpaper.active && roomStore.entered),
  (immersive) => {
    syncAndroidImmersive(immersive);
    if (!immersive) syncAndroidSystemBars();
  },
  { immediate: true }
);

const closeOverlay = () => {
  if (account.opened) { accountPanel.value?.backOrClose(); return true; }
  if (showAbout.value) { showAbout.value = false; return true; }
  if (appearanceStore.isOpen) { appearanceStore.cancel(); return true; }
  if (showRoomSwitcher.value) { showRoomSwitcher.value = false; return true; }
  if (adminStore.showAuthModal) { adminStore.showAuthModal = false; return true; }
  if (userStore.showNameModal) { userStore.showNameModal = false; return true; }
  if (adminStore.showDashboard) { adminStore.showDashboard = false; return true; }
  if (showSearch.value) { showSearch.value = false; return true; }
  if (chatStore.isOpen) { chatStore.toggleChat(); return true; }
  return Boolean(roomLayout.value?.closeNavigation() || landing.value?.closeNavigation());
};

const exitImmersive = () => {
  if (closeOverlay()) return true;
  if (!(wallpaper.active && roomStore.entered)) return false;
  wallpaper.active = false;
  if (typeof document !== 'undefined' && (document.fullscreenElement || document.webkitFullscreenElement)) {
    (document.exitFullscreen?.() ?? document.webkitExitFullscreen?.())?.catch?.(() => {});
  }
  return true;
};

if (typeof window !== 'undefined') {
  window.MusicPartyControl = {
    ...(window.MusicPartyControl || {}),
    exitImmersive
  };
}

watch(() => roomStore.entered, syncPageScroll, { immediate: true });
onUnmounted(() => {
  disposeAndroidShell();
  syncAndroidImmersive(false);
  if (typeof window !== 'undefined' && window.MusicPartyControl?.exitImmersive === exitImmersive) {
    delete window.MusicPartyControl.exitImmersive;
  }
  document.body.classList.remove('mp-scrollable');
  document.documentElement.classList.remove('mp-scrollable');
});

// 新手引导可以随时重看：菜单里发一个事件即可，不必再清浏览器数据。
useEventListener(window, 'music-party:replay-tutorial', async () => {
  // 精简模式与壁纸模式下引导不挂载，先退出来再重放，否则点了没有任何反应。
  if (uiStore.isLiteMode) uiStore.toggleLiteMode();
  if (wallpaper.active) wallpaper.active = false;
  await nextTick();
  tutorialRef.value?.restart?.();
});

let replayAfterGuide = false;
function replayFromGuide() {
  replayAfterGuide = true;
  showAbout.value = false;
}

function onGuideClosed() {
  if (!replayAfterGuide) return;
  replayAfterGuide = false;
  window.dispatchEvent(new CustomEvent('music-party:replay-tutorial'));
}

// 键盘可达性(antislop R-32)：Escape 自上而下关闭最上层浮层
useEventListener(window, 'keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (account.opened) return;
  if (showAbout.value) { e.preventDefault(); showAbout.value = false; return; }
  if (appearanceStore.isOpen) return; // native appearance dialog owns Escape, not the room below it
  if (showRoomSwitcher.value) return; // the native switch dialog owns Escape, not the room below it
  if (adminStore.showAuthModal) { adminStore.showAuthModal = false; return; }
  if (userStore.showNameModal) { userStore.showNameModal = false; return; }
  if (adminStore.showDashboard) { adminStore.showDashboard = false; return; }
  if (showSearch.value) { showSearch.value = false; return; }
  if (chatStore.isOpen) { chatStore.toggleChat(); return; }
  if (roomLayout.value?.closeNavigation()) return;
  if (wallpaper.active && roomStore.entered) wallpaper.active = false;
});

// Cmd/Ctrl+K：随处唤起搜索（房间内、无更高层浮层时）
useEventListener(window, 'keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k') return;
  if (appearanceStore.isOpen || document.querySelector('[aria-modal="true"], dialog[open]')) return;
  if (!hasStarted.value || showRoomSwitcher.value || adminStore.showAuthModal || adminStore.showDashboard || userStore.showNameModal) return;
  e.preventDefault();
  showSearch.value = true;
});

// 页内切换房间时 entered 仍为 true，连接随已确认的房间 ID 切换。
watch(() => roomStore.entered ? roomStore.roomId : null, async (id, previousId) => {
  if (previousId) {
    userStore.showNameModal = false;
    player.disconnect();
    chatStore.setHistory([]);
    chatStore.isLoadingMore = false;
    userStore.setOnlineUsers([]);
    showSearch.value = false;
  }

  if (id && wallpaper.fromLauncher) wallpaper.active = true;
  hasStarted.value = !!id;
  if (id) player.connect();
  else showRoomSwitcher.value = false;

  if (!id || !previousId) {
    await nextTick();
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }
});

const portraitScreen = useMediaQuery('(max-width: 767px)');
const resumeAudio = () => window.dispatchEvent(new CustomEvent('music-party:resume-audio'));

const handleSearchClick = () => {
  // 游客也可先逛：只在「加入队列」时才要求起名，并保留这次点歌意图。
  showSearch.value = true;
};
</script>
