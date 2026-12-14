<template>
  <div class="p-4">
    <div class="mp-panel-heading -mx-4 -mt-4 mb-2 flex items-center justify-between border-b border-medical-200 bg-medical-50 p-4">
      <div>
        <h2 class="m-0 text-sm font-bold text-medical-900">在线成员 <span class="font-mono text-xs text-accent-text">[{{ users.length }}]</span></h2>
        <div class="mt-1 font-mono text-[10px] tracking-widest text-medical-500">{{ playerStore.connected ? 'CONNECTED' : 'OFFLINE' }}</div>
      </div>
      <div class="flex items-center gap-2">
        <button v-if="dismissible" @click="$emit('close')" class="flex items-center justify-center w-11 h-11 -mr-2 text-medical-500 hover:text-medical-900" aria-label="关闭在线成员">
          <X class="w-5 h-5" />
        </button>
      </div>
    </div>

    <div class="space-y-3">
      <!-- 自己 -->
      <div
          id="tutorial-rename"
          class="flex items-center gap-3 pb-3 border-b border-medical-200 border-dashed transition-all duration-300 p-2 -mx-2 rounded"
          :class="[
              isEnqueuerById(userStore.userToken) ? 'bg-accent/10 border-accent/30 shadow-sm' :
              isLikedUser(userStore.userToken) ? 'bg-accent/5' : ''
          ]"
      >
        <div
            class="w-8 h-8 flex items-center justify-center font-bold text-xs transition-colors rounded-none"
            :class="[
                isEnqueuerById(userStore.userToken) ? 'bg-accent text-accent-fg' :
                isLikedUser(userStore.userToken) ? 'bg-accent text-accent-fg' :
                'bg-surface-strong text-white'
            ]"
        >
          <span v-if="isEnqueuerById(userStore.userToken)">DJ</span>
          <Zap v-else-if="isLikedUser(userStore.userToken)" class="w-4 h-4 fill-current" />
          <span v-else>ME</span>
        </div>
        <div class="flex-1 min-w-0">
          <button v-if="account.profile" type="button" class="block w-full min-h-11 truncate text-left text-sm font-bold hover:text-accent-text" aria-label="在账号设置中修改昵称" aria-haspopup="dialog" @click="account.openSettings()">{{ account.profile.name }}</button>
          <input v-else
              v-model="newName"
              maxlength="20"
              @blur="doRename"
              @keydown.enter="!$event.isComposing && $event.target.blur()"
              aria-label="你的昵称，回车保存"
              class="w-full min-h-11 bg-transparent border-b border-transparent focus:border-accent outline-none text-sm font-bold"
              :class="isEnqueuerById(userStore.userToken) ? 'text-accent-text' : 'text-medical-900'"
          />
        </div>

        <!-- 使用 CSS 类控制动画 -->
        <div v-if="isEnqueuerById(userStore.userToken)" class="flex gap-0.5 items-end h-4">
          <div class="bar bar-1 bg-accent"></div>
          <div class="bar bar-2 bg-accent"></div>
          <div class="bar bar-3 bg-accent"></div>
        </div>
        <div v-else class="w-2 h-2 bg-accent rounded-full animate-pulse"></div>
      </div>

      <!-- 其他人 -->
      <div
          v-for="u in others"
          :key="u.sessionId"
          class="flex items-center gap-3 transition-all duration-300 p-2 -mx-2 rounded"
          :class="[
              isEnqueuerById(u.token) ? 'bg-accent/5' :
              isLikedUser(u.token) ? 'bg-accent/5' : ''
          ]"
      >
        <div
            class="w-8 h-8 flex items-center justify-center font-bold text-xs transition-colors rounded-none"
            :class="[
                isEnqueuerById(u.token) ? 'bg-accent text-accent-fg' :
                isLikedUser(u.token) ? 'bg-accent text-accent-fg' :
                'bg-medical-200 text-medical-700'
            ]"
        >
          <span v-if="isEnqueuerById(u.token)">DJ</span>
          <Zap v-else-if="isLikedUser(u.token)" class="w-4 h-4 fill-current" />
          <span v-else>OP</span>
        </div>
        <div
            class="text-sm font-bold truncate flex-1"
            :class="isEnqueuerById(u.token) ? 'text-accent-text' : 'text-medical-900'"
        >
          {{ u.name }}
        </div>

        <!-- 使用 CSS 类控制动画 -->
        <div v-if="isEnqueuerById(u.token)" class="flex gap-0.5 items-end h-4">
          <div class="bar bar-1 bg-accent"></div>
          <div class="bar bar-2 bg-accent"></div>
          <div class="bar bar-3 bg-accent"></div>
        </div>
        <div v-else class="w-2 h-2 bg-accent rounded-full"></div>
      </div>
    </div>

    <!-- 直播流人数 -->
    <div v-if="playerStore.streamListenerCount > 0" class="mt-4 pt-3 border-t border-medical-200 border-dashed">
      <div class="flex items-center gap-3 p-2 -mx-2">
        <div class="w-8 h-8 flex items-center justify-center bg-medical-200 text-medical-700 font-bold text-[10px] rounded-none">
          LIVE
        </div>
        <div class="text-xs font-bold text-medical-800">
          流在线 [{{ playerStore.streamListenerCount }}]
        </div>
        <div class="flex-1"></div>
        <div class="w-2 h-2 bg-medical-400 rounded-full animate-pulse"></div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { useUserStore } from '../stores/user';
import { useAccountStore } from '../stores/account';
import { usePlayerStore } from '../stores/player';
import { Zap, X } from 'lucide-vue-next';

defineProps({ dismissible: { type: Boolean, default: false } });
defineEmits(['close']);

const userStore = useUserStore();
const account = useAccountStore();
const playerStore = usePlayerStore();
const users = computed(() => userStore.onlineUsers);
const me = computed(() => userStore.currentUser);
const newName = ref(me.value.name);

const isLikedUser = (token) => {
  if (!playerStore.nowPlaying) return false;
  return playerStore.nowPlaying.likedUserIds?.includes(token);
};

watch(() => me.value.name, (n) => newName.value = n);

const others = computed(() => users.value.filter(u => u.token !== userStore.userToken));

const doRename = () => {
  newName.value = newName.value.trim() || me.value.name;
  if (!account.profile && newName.value !== me.value.name) {
    playerStore.renameUser(newName.value);
  }
};

const isEnqueuerById = (token) => {
  if (!playerStore.nowPlaying) return false;
  // 后端 NowPlayingInfo 现在存的是 enqueuedById (Token)
  // 我们比较：这首歌的Token === 列表里该用户的Token
  return playerStore.nowPlaying.enqueuedById === token;
};
</script>

<style scoped>
/* 使用标准 CSS 实现跳动效果 */
.bar {
  width: 3px;
  border-radius: 1px;
  /* 使用 transform 性能更好 */
  transform-origin: bottom;
  animation: level-meter infinite var(--mp-breathe);
}

.bar-1 { animation-duration: 0.6s; height: 60%; }
.bar-2 { animation-duration: 0.8s; height: 100%; }
.bar-3 { animation-duration: 0.5s; height: 40%; }

@keyframes level-meter {
  0%, 100% { transform: scaleY(0.4); }
  50% { transform: scaleY(1); }
}
</style>
