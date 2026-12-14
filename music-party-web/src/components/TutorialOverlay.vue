<template>
  <div v-if="isActive" class="fixed inset-x-0 top-[var(--inset-top)] bottom-[var(--inset-bottom)] z-[120] pointer-events-auto">
    <!-- 背景遮罩 (半透明黑) -->
    <div class="absolute inset-0 bg-scrim/60 transition-opacity duration-500"></div>

    <!-- 聚光灯效果 (可选，或者直接显示高亮框) -->
    <!-- 我们使用一个绝对定位的高亮框来框住目标元素 -->
    <div
        v-if="targetRect"
        class="absolute border-2 border-accent shadow-[0_0_20px_rgb(var(--accent))] transition-[top,left,width,height] duration-300 ease-blend pointer-events-none"
        :style="{
          top: targetRect.top - 4 + 'px',
          left: targetRect.left - 4 + 'px',
          width: targetRect.width + 8 + 'px',
          height: targetRect.height + 8 + 'px',
          borderRadius: '4px'
        }"
    >
      <!-- 装饰角标 -->
      <div class="absolute -top-1 -left-1 w-3 h-3 border-t-2 border-l-2 border-accent bg-transparent"></div>
      <div class="absolute -top-1 -right-1 w-3 h-3 border-t-2 border-r-2 border-accent bg-transparent"></div>
      <div class="absolute -bottom-1 -left-1 w-3 h-3 border-b-2 border-l-2 border-accent bg-transparent"></div>
      <div class="absolute -bottom-1 -right-1 w-3 h-3 border-b-2 border-r-2 border-accent bg-transparent"></div>
    </div>

    <!-- 提示框 -->
    <div
        v-if="currentStep"
        ref="tooltipRef"
        role="dialog"
        aria-modal="true"
        aria-label="新手引导"
        tabindex="-1"
        class="absolute bg-surface-1 border border-medical-200 p-4 shadow-xl transition-[top,left,opacity] duration-300 ease-blend chamfer-br flex flex-col gap-3 focus:outline-none"
        :class="positioned ? 'opacity-100' : 'opacity-0'"
        :style="tooltipStyle"
    >
      <div class="flex items-center justify-between border-b border-medical-100 pb-2">
        <span class="text-xs font-mono font-bold text-accent-text">TUTORIAL_SYSTEM // {{ currentStepIndex + 1 }}/{{ steps.length }}</span>
        <button @click="skipTutorial" class="min-h-11 px-2 -mr-2 text-xs text-medical-600 hover:text-medical-900 font-mono" aria-label="跳过新手引导">[SKIP]</button>
      </div>
      
      <div class="text-sm font-bold text-medical-900 leading-relaxed">
        {{ currentDisplayContent }}
      </div>

      <div class="flex justify-end pt-2">
        <button
            @click="nextStep"
            class="px-4 py-2 min-h-11 bg-surface-strong text-white text-xs font-bold hover:bg-accent hover:text-accent-fg transition-colors chamfer-br"
        >
          {{ currentStepIndex === steps.length - 1 ? 'FINISH' : 'NEXT >' }}
        </button>
      </div>

      <!-- 连接线 (简单的视觉装饰) -->
      <div 
        class="absolute w-4 h-4 bg-surface-1 border-l border-b border-medical-200 transform rotate-45"
        :class="arrowClass"
        :style="{ left: 'var(--arrow-left)' }"
      ></div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, nextTick, watch } from 'vue';
import { useWindowSize, useEventListener } from '@vueuse/core';
import { useFocusTrap } from '../composables/useFocusTrap';

const isActive = ref(false);
const currentStepIndex = ref(0);
const targetRect = ref(null);
// 标记当前是否在使用移动端目标
const isUsingMobileTarget = ref(false);

const { width, height } = useWindowSize();

const STORAGE_KEY = 'mp_tutorial_done_v1';

const steps = [
  {
    targetId: 'tutorial-rename',
    mobileTargetId: 'tutorial-more',
    content: '点自己的昵称即可改名。访客按回车保存，已登录用户会打开账号设置。',
    mobileContent: '点「更多 → 在线成员」查看同房听众。登录后的昵称可在人像入口的账号设置中修改。'
  },
  {
    targetId: 'tutorial-search',
    content: '点击搜索按钮寻找歌曲。在此处也可以通过搜索用户名来查看平台账号歌单。'
  },
  {
    targetId: 'tutorial-like',
    content: '点击中间的封面可以为当前歌曲点赞。'
  },
  {
    targetId: 'tutorial-queue',
    mobileTargetId: 'tutorial-queue-bar',
    compactTargetId: 'tutorial-more',
    content: '这里是播放队列。悬停在歌曲上可以进行置顶或删除操作。',
    mobileContent: '点这里查看播放队列。平板上可从「更多 → 播放队列」打开。'
  },
  {
    targetId: 'tutorial-pause',
    mobileTargetId: 'tutorial-pause-mobile',
    content: '注意：暂停/播放是全局生效的，会影响所有在线听众，请谨慎操作。'
  },
  {
    targetId: 'tutorial-download',
    mobileTargetId: 'tutorial-download-mobile',
    content: '听到喜欢的歌？点击这里可以直接下载当前播放的音频文件。'
  },
  {
    targetId: 'tutorial-random',
    mobileTargetId: 'tutorial-random-mobile',
    content: '随机播放模式采用“公平随机”算法，确保每个人点的歌都有均等的机会被播放。'
  },
  {
    targetId: 'tutorial-chat',
    mobileTargetId: 'tutorial-chat-mobile',
    content: '点击浮动按钮打开聊天窗口，可以和其他人聊天或查看记录。按钮可以拖动。',
    mobileContent: '点击右上角的聊天按钮，可以和其他人聊天或查看记录。'
  },
  {
    targetId: 'tutorial-source',
    content: '点击底部的小封面，可以跳转到歌曲的源网页。'
  }
];

const currentStep = computed(() => steps[currentStepIndex.value]);

const currentDisplayContent = computed(() => {
  if (isUsingMobileTarget.value && currentStep.value.mobileContent) {
    return currentStep.value.mobileContent;
  }
  return currentStep.value.content;
});

const tooltipRef = ref(null);
const tooltipStyle = ref({});
// 首次定位完成前不要从 (0,0) 滑进来：那一段 300ms 的 transition 就是一次跳动
const positioned = ref(false);
const arrowClass = ref('');

// 既已宣告 aria-modal，就必须把键盘锁在浮层内——否则 Tab 会跑到底层控件，
// 与其余 5 个浮层（房间门／改名／管理登录／搜索／管理台）不一致。
// 初始焦点落在对话框本体（供读屏播报 aria-label），Tab 再进入 [SKIP]／NEXT。
useFocusTrap(
  computed(() => isActive.value && !!currentStep.value),
  tooltipRef,
  { initialFocus: () => tooltipRef.value }
);

// 检查元素是否可见（且有大小）
const isElementVisible = (el) => {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
};

const updatePosition = async () => {
  if (!isActive.value) return;
  await nextTick();
  
  const step = currentStep.value;
  let el = document.getElementById(step.targetId);
  isUsingMobileTarget.value = false;
  
  // 如果主目标不可见，尝试移动端目标
  if (!isElementVisible(el)) {
    const fallback = width.value >= 768 && step.compactTargetId ? step.compactTargetId : step.mobileTargetId;
    if (fallback) {
      const mobileEl = document.getElementById(fallback);
      if (isElementVisible(mobileEl)) {
        el = mobileEl;
        isUsingMobileTarget.value = true;
      }
    }
  }

  if (!isElementVisible(el)) {
    // 如果都找不到，自动跳过
    console.warn(`Tutorial target ${step.targetId} (or mobile) not found, skipping.`);
    if (currentStepIndex.value < steps.length - 1) {
      currentStepIndex.value++;
      return; 
    } else {
      finishTutorial();
      return;
    }
  }

  const rect = el.getBoundingClientRect();
  targetRect.value = rect;

  // 计算 Tooltip 位置
  const screenWidth = window.innerWidth;
  const screenHeight = window.innerHeight;
  const maxWidth = Math.min(300, screenWidth - 32); 
  
  // 渲染后再获取实际高度以进行精准定位
  await nextTick();
  const actualHeight = tooltipRef.value ? tooltipRef.value.offsetHeight : 150;
  const margin = 12;

  let top, left;
  let arrowPos = '';

  const spaceBelow = screenHeight - rect.bottom;
  const spaceAbove = rect.top;

  // 决定放在上面还是下面
  if (spaceBelow > actualHeight + margin + 20) {
    top = rect.bottom + margin;
    arrowPos = 'top';
  } else if (spaceAbove > actualHeight + margin + 20) {
    top = rect.top - actualHeight - margin;
    arrowPos = 'bottom';
  } else {
    // 空间都不足，尝试强行放置并修正 Y 轴边界
    if (spaceBelow > spaceAbove) {
      top = rect.bottom + margin;
      arrowPos = 'top';
    } else {
      top = rect.top - actualHeight - margin;
      arrowPos = 'bottom';
    }
  }

  // 边界修正 (Y轴) - 核心修复点：确保不超出屏幕底部
  if (top + actualHeight > screenHeight - 16) {
    top = screenHeight - actualHeight - 16;
  }
  if (top < 16) top = 16;

  // 水平居中对齐目标
  left = rect.left + (rect.width / 2) - (maxWidth / 2);

  // 边界修正 (X轴)
  if (left < 16) left = 16;
  if (left + maxWidth > screenWidth - 16) left = screenWidth - maxWidth - 16;

  tooltipStyle.value = {
    top: `${top}px`,
    left: `${left}px`,
    width: `${maxWidth}px`
  };

  // 箭头样式
  if (arrowPos === 'top') {
    arrowClass.value = `-top-2 bg-surface-1 border-t border-l border-medical-200 rotate-45`;
  } else {
    arrowClass.value = `-bottom-2 bg-surface-1 border-b border-r border-medical-200 rotate-45`;
  }
  
  // 计算箭头相对于 tooltip 的水平位置
  const targetCenter = rect.left + (rect.width / 2);
  const arrowLeft = targetCenter - left;
  const clampedArrowLeft = Math.max(12, Math.min(maxWidth - 12, arrowLeft));
  
  // 将箭头位置注入 style
  tooltipStyle.value['--arrow-left'] = `${clampedArrowLeft}px`;

  // 等样式真正落到节点上再显示，避免初始帧从左上角滑到目标位置
  await nextTick();
  positioned.value = true;
};

useEventListener(window, 'keydown', (e) => {
  if (isActive.value && e.key === 'Escape') skipTutorial();
});

const nextStep = () => {
  if (currentStepIndex.value < steps.length - 1) {
    currentStepIndex.value++;
  } else {
    finishTutorial();
  }
};

const skipTutorial = () => {
  finishTutorial();
};

const finishTutorial = () => {
  isActive.value = false;
  localStorage.setItem(STORAGE_KEY, 'true');
};

const startTutorial = () => {
  // 检查是否已完成（手动重看走 restart，不受这个标记限制）
  if (localStorage.getItem(STORAGE_KEY)) return;
  
  // 延迟一点启动，等待 UI 渲染完成
  setTimeout(() => {
    isActive.value = true;
    updatePosition();
  }, 1000);
};

// 监听窗口大小变化重新定位
watch([width, height, currentStepIndex], updatePosition);

// 暴露给外部调用（例如手动重新开始教程）
const restart = () => {
  currentStepIndex.value = 0;
  isActive.value = true;
  updatePosition();
};

onMounted(() => {
  startTutorial();
});

defineExpose({ restart });
</script>
