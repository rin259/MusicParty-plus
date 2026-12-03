// ... existing code ...
<template>
  <div class="relative w-full h-full overflow-hidden" :class="{ 'wallpaper-console': wallpaper.active, 'wallpaper-console-compact': wallpaper.active && isMobile && !isBedsideWallpaper, 'wallpaper-bedside': isBedsideWallpaper }">

    <!-- 移动端床头柜沉浸模式：左侧封面与切歌/音量控件，中间圆环可视化，右侧歌词与音频计量 -->
    <div v-if="isBedsideWallpaper" class="relative flex h-full w-full items-center justify-center overflow-hidden">
      <!-- LAYER 0: 点光源 + 网格 + 频谱字标 -->
      <div class="pointer-events-none absolute inset-0 z-0">
        <canvas ref="lightsRef" aria-hidden="true" class="absolute inset-0 h-full w-full"></canvas>
        <div class="absolute inset-0 bg-[linear-gradient(rgb(var(--medical-900)/0.04)_1px,transparent_1px),linear-gradient(90deg,rgb(var(--medical-900)/0.04)_1px,transparent_1px)] bg-[size:32px_32px]"></div>
        <div aria-hidden="true" class="absolute inset-0 flex items-center justify-center select-none">
          <div ref="wordRef" class="spectral-word text-[13vw] font-bold tracking-tighter whitespace-nowrap blur-[3px]">
            <span v-for="(ch, i) in wordLetters" :key="i" class="spectral-letter">{{ ch === ' ' ? ' ' : ch }}</span>
          </div>
        </div>
      </div>

      <!-- LAYER 1: 圆环可视化保持位于屏幕正中 -->
      <div class="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
        <canvas
            ref="canvasRef"
            width="1200"
            height="1200"
            class="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
        ></canvas>
      </div>

      <!-- 快捷退出按钮 -->
      <button
          type="button"
          class="pointer-events-auto absolute right-2 top-2 z-30 flex h-9 items-center gap-1 border border-medical-200 bg-surface-1/80 px-2.5 font-mono text-[10px] font-bold text-medical-600 backdrop-blur-sm hover:border-accent hover:text-accent-text"
          aria-label="退出壁纸模式"
          title="退出壁纸模式"
          @click="wallpaper.active = false"
      >
        <X class="h-3.5 w-3.5" aria-hidden="true" />
        <span>退出</span>
      </button>

      <!-- LAYER 2: 左右床头柜分栏 -->
      <div class="relative z-20 grid h-full w-full grid-cols-2 items-center gap-3 px-3 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:gap-6 sm:px-6">
        <!-- 左侧：专辑封面 + 曲目信息 + 切歌/播放/音量控件 -->
        <div class="pointer-events-auto flex min-w-0 flex-col items-center justify-center gap-2 sm:gap-3">
          <button
              id="tutorial-like"
              ref="coverBoxRef"
              type="button"
              :disabled="!player.nowPlaying"
              :aria-label="!player.nowPlaying ? '当前没有歌曲' : (hasLiked ? '已点赞，再点一次再次点赞' : '为当前歌曲点赞')"
              :aria-pressed="!!hasLiked"
              class="relative block aspect-square w-[clamp(5.75rem,min(34vw,42dvh),13.5rem)] overflow-hidden border border-surface-1 bg-medical-50 shadow-2xl chamfer-br transition-transform duration-500"
              :class="player.isPaused ? 'scale-95 grayscale' : 'scale-100'"
              @click="handleCoverClick"
          >
            <CoverImage v-if="currentCover" :src="currentCover" class="h-full w-full" />
            <div v-else class="absolute inset-0 flex flex-col items-center justify-center text-medical-500">
              <div class="mb-2 h-10 w-10 rotate-45 border-2 border-medical-300"></div>
              <span class="font-mono text-[10px] tracking-widest">NO MEDIA</span>
            </div>
            <div v-if="player.isLoading" class="absolute inset-x-0 bottom-0 z-50 bg-scrim/80 px-2 pb-1 pt-1 text-white">
              <div class="flex items-center gap-1.5 font-mono text-[9px] tracking-[0.14em]">
                <SignalLight active tick />
                <span class="truncate">FETCHING...</span>
              </div>
              <SignalRail active variant="sweep" class="mt-1" />
            </div>
            <div class="pointer-events-none absolute inset-0 z-10 bg-[url('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAADCAYAAABS3WWCAAAAE0lEQVQYV2NkYGD4zwABjFAQAwBATgMJy2B8NAAAAABJRU5ErkJggg==')] opacity-20"></div>
            <div class="absolute left-0 top-0 z-20 bg-scrim/80 px-2 py-0.5 font-mono text-[9px] font-bold text-white chamfer-br">
              {{ !player.nowPlaying ? 'IDLE' : player.isPaused ? 'PAUSED' : 'PLAYING' }}
            </div>
            <div v-if="isBursting" class="pointer-events-none absolute inset-0 z-30 border-2 border-accent bg-accent/20 animate-ping"></div>
          </button>

          <div class="w-full max-w-[15rem] text-center">
            <h2 class="m-0 line-clamp-1 text-sm font-bold leading-tight text-medical-900 sm:text-base">
              {{ player.nowPlaying?.music.name || '系统待机' }}
            </h2>
            <p class="mt-0.5 truncate text-[11px] text-medical-600">
              {{ player.nowPlaying?.music.artists?.join(' / ') || 'WAITING FOR SIGNAL' }}
            </p>
            <div class="mt-1.5 flex items-center gap-2 font-mono text-[9px] tabular-nums text-medical-500">
              <div class="h-1 flex-1 overflow-hidden bg-medical-200/80">
                <div class="h-full bg-accent transition-[width] duration-200" :style="{ width: bedsideProgressPercent + '%' }"></div>
              </div>
              <span class="shrink-0">{{ formatDuration(player.localProgress) }} / {{ formatDuration(player.nowPlaying?.music.duration || 0) }}</span>
            </div>
          </div>

          <!-- 播放/切歌 + 音量控件 -->
          <div class="w-full max-w-[15rem] border border-medical-200 bg-surface-1/75 px-2.5 py-2 backdrop-blur-sm">
            <div class="flex items-center justify-center gap-2">
              <button
                  type="button"
                  :disabled="player.isPauseLocked && !player.isPaused"
                  class="flex h-10 w-10 items-center justify-center bg-surface-strong text-white transition-colors hover:bg-accent hover:text-accent-fg disabled:opacity-45"
                  :aria-label="player.isPaused ? '播放' : '暂停'"
                  @click="player.togglePause"
              >
                <Lock v-if="player.isPauseLocked && !player.isPaused" class="h-4 w-4" />
                <Play v-else-if="player.isPaused" class="h-4 w-4 fill-current" />
                <Pause v-else class="h-4 w-4 fill-current" />
              </button>
              <button
                  type="button"
                  :disabled="isSkipDisabled"
                  class="relative flex h-10 w-10 items-center justify-center border transition-colors disabled:opacity-45"
                  :class="voteActive ? 'border-accent bg-accent text-accent-fg' : 'border-medical-200 bg-medical-50 text-medical-700 hover:border-accent hover:text-accent-text'"
                  :aria-label="skipBtnTitle"
                  :title="skipBtnTitle"
                  @click="player.playNext"
              >
                <SkipForward class="h-4 w-4 fill-current" />
                <span v-if="voteCountdownText" class="absolute -right-1 -top-1 bg-scrim px-1 font-mono text-[9px] leading-4 text-white">{{ voteCountdownText }}</span>
                <span v-else-if="voteBadgeText" class="absolute -right-1 -top-1 bg-accent px-1 font-mono text-[9px] font-bold leading-4 text-accent-fg">{{ voteBadgeText }}</span>
              </button>
            </div>
            <div class="mt-1.5 flex items-center gap-1.5">
              <button
                  type="button"
                  class="flex h-9 w-9 shrink-0 items-center justify-center text-medical-600 hover:text-medical-900"
                  :aria-label="uiStore.volume === 0 ? '取消静音' : '静音'"
                  @click="toggleBedsideMute"
              >
                <VolumeX v-if="uiStore.volume === 0" class="h-4 w-4" />
                <Volume1 v-else-if="uiStore.volume < 0.5" class="h-4 w-4" />
                <Volume2 v-else class="h-4 w-4" />
              </button>
              <input
                  v-model.number="uiStore.volume"
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  class="mp-range h-9 flex-1 min-w-0"
                  aria-label="音量"
              />
              <span class="w-8 shrink-0 text-right font-mono text-[10px] tabular-nums text-medical-600">{{ Math.round(uiStore.volume * 100) }}%</span>
            </div>
          </div>
        </div>

        <!-- 右侧：同步歌词 + 音频计量组件 -->
        <div class="pointer-events-none flex h-full min-h-0 min-w-0 flex-col justify-between gap-2 py-2 pt-8 sm:pt-6">
          <div class="flex min-h-0 flex-1 flex-col justify-end overflow-hidden font-mono">
            <div class="mb-1 border-b border-accent/30 pb-1 text-[10px] tracking-widest text-accent-text">
              {{ parsedLyrics.length ? 'LYRIC_SYSTEM' : (player.nowPlaying ? 'TRACK_DATA · NO LYRIC' : 'TRACK_DATA') }}
            </div>
            <div class="flex min-h-0 flex-col justify-end space-y-1 text-xs font-normal leading-tight">
              <template v-if="parsedLyrics.length === 0">
                <div v-if="player.nowPlaying" class="w-full font-mono text-[10px]">
                  <div
                      v-for="fact in trackFacts"
                      :key="fact.k"
                      class="flex items-baseline justify-between gap-2 border-b border-medical-200/60 py-0.5 last:border-0"
                  >
                    <span class="tracking-[0.1em] text-medical-500">{{ fact.k }}</span>
                    <span class="truncate text-medical-800">{{ fact.v }}</span>
                  </div>
                </div>
                <div v-else class="flex items-center text-medical-500 opacity-70">
                  <span class="mr-1.5 text-[10px] text-accent-text">&gt;</span>IDLE · NO TRACK
                </div>
              </template>
              <div
                  v-else
                  v-for="(line, i) in activeLines"
                  :key="line.time"
                  class="flex items-start transition-all duration-300"
                  :class="i === activeLines.length - 1 ? 'font-bold text-medical-900' : 'text-medical-500'"
              >
                <span class="mr-1.5 shrink-0 text-[10px] text-accent-text" :class="{ 'animate-pulse': i === activeLines.length - 1 }">&gt;</span>
                <span class="min-w-0 break-words">{{ line.text }}</span>
              </div>
            </div>
          </div>

          <!-- 音频计量组件（响应式适配床头柜右侧栏） -->
          <div class="relative ml-auto w-full max-w-[240px] shrink-0 select-none font-mono text-[9.5px] text-medical-500 sm:text-[10px]" aria-label="音量计">
            <div class="absolute inset-0 bg-medical-50/78 chamfer-tl"></div>
            <span ref="srRef" role="status" aria-live="polite" class="sr-only"></span>
            <div ref="telemetryRef" aria-hidden="true" class="relative flex flex-col gap-1 px-2 py-1.5">
              <div class="flex items-baseline justify-between tracking-[0.14em] text-medical-500">
                <span class="truncate">AUDIO_TELEMETRY</span>
                <span class="shrink-0 text-[8.5px]">REL dB</span>
              </div>
              <div v-for="band in telemetryBands" :key="band.key" :data-band="band.key" class="flex items-center gap-1.5 sm:gap-2">
                <span class="w-7 shrink-0 text-[8.5px] tracking-[0.1em]">{{ band.label }}</span>
                <span class="relative h-1.5 flex-1 overflow-hidden bg-medical-200/70">
                  <span class="telem-bar"></span>
                  <span class="telem-peak"></span>
                </span>
                <span class="telem-value w-9 shrink-0 text-right text-[9.5px] tabular-nums text-medical-800">---</span>
              </div>
              <div class="flex items-baseline justify-between gap-1 border-t border-medical-200/60 pt-1 text-[8.5px] tabular-nums text-medical-600 sm:text-[9.5px]">
                <span>C <span data-meta="crest">0.0</span></span>
                <span>P <span data-meta="peak">0.0</span></span>
                <span>R <span data-meta="rms">0.0</span></span>
                <span data-meta="clip" class="text-danger" style="visibility: hidden">CLIP!</span>
              </div>
              <div class="hidden space-y-0.5 pt-0.5 text-[8.5px] leading-tight tabular-nums sm:block">
                <div data-line></div>
                <div data-line></div>
                <div data-line></div>
              </div>
              <div data-meta="link" class="truncate pt-0.5 text-[8.5px] text-medical-500">LINK SEARCHING · QUEUE 0</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 移动端：独立纵向流式布局。桌面那套绝对定位的歌词/遥测/封面在窄屏会互相压叠，
         这里不再复用，改为封面 → 标题 → 歌词/曲目信息 的自然顺序，内容可滚动。 -->
    <div v-else-if="isMobile" class="relative h-full overflow-y-auto mp-scroll">
      <div aria-hidden="true" class="pointer-events-none absolute inset-0 opacity-40">
        <div class="absolute inset-0 bg-[linear-gradient(rgb(var(--medical-900)/0.04)_1px,transparent_1px),linear-gradient(90deg,rgb(var(--medical-900)/0.04)_1px,transparent_1px)] bg-[size:32px_32px]"></div>
      </div>

      <div class="relative z-10 flex min-h-full flex-col">
      <div class="mx-auto my-auto flex w-full max-w-md flex-col gap-3 px-4 pb-6 pt-4">
        <!-- 曲目元信息：状态在封面角标里，这里只留来源/时长/队列，避免重复 -->
        <div v-if="!wallpaper.active" class="truncate text-center font-mono text-[9px] tracking-[0.16em] text-medical-500">
          {{ metaLine || 'SYSTEM IDLE' }}
        </div>

        <!-- 封面 + 点赞 -->
        <div class="mobile-cover mx-auto w-full max-w-[min(60vw,14rem)]">
          <button
              id="tutorial-like"
              type="button"
              :disabled="!player.nowPlaying"
              :aria-label="!player.nowPlaying ? '当前没有歌曲' : (hasLiked ? '已点赞，再点一次再次点赞' : '为当前歌曲点赞')"
              :aria-pressed="!!hasLiked"
              class="relative block aspect-square w-full overflow-hidden border border-surface-1 bg-medical-50 shadow-2xl chamfer-br"
              @click="handleCoverClick"
          >
            <CoverImage v-if="currentCover" :src="currentCover" class="h-full w-full" />
            <div v-else class="absolute inset-0 flex flex-col items-center justify-center text-medical-500">
              <div class="mb-2 h-12 w-12 rotate-45 border-2 border-medical-300"></div>
              <span class="font-mono text-[10px] tracking-widest">NO MEDIA</span>
            </div>
            <div class="pointer-events-none absolute inset-0 z-10 bg-[url('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAADCAYAAABS3WWCAAAAE0lEQVQYV2NkYGD4zwABjFAQAwBATgMJy2B8NAAAAABJRU5ErkJggg==')] opacity-20"></div>
            <div class="absolute left-0 top-0 z-20 bg-scrim/80 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
              {{ !player.nowPlaying ? 'IDLE' : player.isPaused ? 'PAUSED' : 'PLAYING' }}
            </div>
            <div v-if="player.nowPlaying" class="absolute inset-x-0 bottom-0 z-20 flex items-center justify-between gap-2 bg-scrim/75 px-2.5 py-1.5 backdrop-blur-sm">
              <span class="font-mono text-[9px] tracking-[0.1em] text-white/85">{{ hasLiked ? '已点赞 · 再点一次' : '点按封面点赞' }}</span>
              <span class="flex items-center gap-1 font-mono text-[10px] font-bold" :class="hasLiked ? 'text-accent' : 'text-white'">
                <Zap class="h-3 w-3" :class="hasLiked ? 'fill-accent text-accent' : ''" />
                <span v-if="likeCount">{{ likeCount }}</span>
              </span>
            </div>
            <div v-if="isBursting" class="pointer-events-none absolute inset-0 z-30 border-2 border-accent bg-accent/20 animate-ping"></div>
          </button>

          <div v-if="!wallpaper.active" class="mt-2 flex items-center justify-between gap-2 font-mono text-[10px] text-medical-500">
            <span v-if="player.nowPlaying?.enqueuedById" class="min-w-0 truncate">
              REQ_BY <span class="text-medical-800">{{ userStore.resolveName(player.nowPlaying.enqueuedById, player.nowPlaying.enqueuedByName) }}</span>
            </span>
            <span v-else class="min-w-0 truncate">WAITING FOR SIGNAL</span>
            <button
                type="button"
                :disabled="!player.nowPlaying"
                class="flex min-h-11 flex-shrink-0 items-center gap-1 border border-medical-200 bg-medical-50 px-3 font-mono text-[10px] font-bold text-medical-600 active:bg-medical-100 disabled:opacity-40"
                :aria-label="hasLiked ? '已点赞，再点一次再次点赞' : '为当前歌曲点赞'"
                @click="confirmLike"
            >
              <Zap class="h-3 w-3" :class="hasLiked ? 'fill-accent text-accent' : ''" />
              点赞
            </button>
          </div>
        </div>

        <!-- 曲目 -->
        <div class="text-center">
          <h2 class="m-0 line-clamp-2 text-xl font-bold leading-tight tracking-tight text-medical-900">
            {{ player.nowPlaying?.music.name || '系统待机' }}
          </h2>
          <p class="mt-1 truncate text-xs text-medical-500">
            {{ player.nowPlaying?.music.artists?.join(' / ') || '选择一首歌，或者等下一首' }}
          </p>
        </div>

        <!-- 歌词：固定两行高度，当前句原地替换，不再整块上下移动 -->
        <div v-if="parsedLyrics.length" class="mx-auto w-full max-w-[19rem] border border-medical-200 bg-surface-1/85 p-3">
          <div class="mb-2 flex items-center justify-between font-mono text-[9px] tracking-[0.16em] text-medical-500">
            <span>LYRICS</span><span>SYNC</span>
          </div>
          <div class="flex min-h-[3.5rem] flex-col justify-center gap-1 text-center">
            <p class="line-clamp-2 min-h-[2.5rem] text-sm font-bold leading-5 text-medical-900">{{ mobileCurrentLine || '…' }}</p>
            <p class="line-clamp-1 min-h-[1rem] text-[11px] leading-4 text-medical-500">{{ mobileNextLine }}</p>
          </div>
        </div>

        <!-- 无歌词：两列曲目信息，不再做成横跨整屏的键值行 -->
        <div v-else-if="mobileFacts.length" class="mx-auto w-full max-w-[19rem] border border-medical-200 bg-surface-1/85 p-3">
          <div class="mb-2 flex items-center justify-between font-mono text-[9px] tracking-[0.16em] text-medical-500">
            <span>TRACK_DATA</span><span>NO LYRIC</span>
          </div>
          <div class="grid grid-cols-2 gap-x-3 gap-y-2">
            <div v-for="fact in mobileFacts" :key="fact.k" class="min-w-0 border-l border-medical-200 pl-2">
              <div class="font-mono text-[9px] tracking-[0.12em] text-medical-500">{{ fact.k }}</div>
              <div class="truncate text-[11px] font-bold text-medical-800">{{ fact.v }}</div>
            </div>
          </div>
        </div>

        <div v-else-if="!player.nowPlaying" class="text-center font-mono text-[10px] tracking-[0.16em] text-medical-500">IDLE · 等待下一首</div>
      </div>
      </div>
    </div>

    <!-- 桌面端：保留原有的舞台式绝对定位布局 -->
    <div v-else class="relative flex h-full w-full items-center justify-center overflow-hidden">

    <!-- LAYER 0: 静态背景层 (最底层) -->
    <div class="absolute inset-0 z-0 pointer-events-none">
      <!-- 16 颗宽柔点光源：连续游走，各自响应一段连续频带 -->
      <canvas ref="lightsRef" aria-hidden="true" class="absolute inset-0 w-full h-full"></canvas>
      <div class="absolute inset-0 bg-[linear-gradient(rgb(var(--medical-900)/0.04)_1px,transparent_1px),linear-gradient(90deg,rgb(var(--medical-900)/0.04)_1px,transparent_1px)] bg-[size:40px_40px]"></div>
      <!-- 频谱字标：取时频谱之思想（频率→位置、能量→强度、时间→余辉），落在本站字标上 -->
      <div aria-hidden="true" class="absolute inset-0 flex items-center justify-center select-none">
        <div ref="wordRef" class="spectral-word text-[12vw] font-bold tracking-tighter whitespace-nowrap blur-[3px]">
          <span v-for="(ch, i) in wordLetters" :key="i" class="spectral-letter">{{ ch === ' ' ? ' ' : ch }}</span>
        </div>
      </div>
      <!-- 四角标记 -->
      <div class="absolute top-10 left-10 w-8 h-8 border-t-2 border-l-2 border-medical-300"></div>
      <div class="absolute top-10 right-10 w-8 h-8 border-t-2 border-r-2 border-medical-300"></div>
      <div class="absolute bottom-10 left-10 w-8 h-8 border-b-2 border-l-2 border-medical-300"></div>
      <div class="absolute bottom-10 right-10 w-8 h-8 border-b-2 border-r-2 border-medical-300"></div>
    </div>

    <!-- LAYER 1: 动态视觉层 (Canvas) -->
    <div class="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
      <canvas
          ref="canvasRef"
          width="1200"
          height="1200"
          class="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
      ></canvas>
    </div>

    <!-- LAYER 2: 信息层 (歌词 & 日志) -->
    <div class="absolute inset-0 z-20 pointer-events-none">
      <!-- 左侧：同步歌词 -->
      <div class="console-lyrics absolute font-mono transition-all duration-300
                  inset-x-0 bottom-7 flex flex-col items-center justify-end h-64 pb-2
                  md:inset-auto md:bottom-10 md:left-10 md:items-start md:justify-end md:h-auto md:w-80
      ">
        <div class="hidden md:block text-[10px] text-accent-text mb-1 tracking-widest border-b border-accent/30 pb-1">
          {{ parsedLyrics.length ? 'LYRIC_SYSTEM' : (player.nowPlaying ? 'TRACK_DATA · NO LYRIC' : 'TRACK_DATA') }}
        </div>
        <div class="w-full space-y-1 text-xs font-normal leading-tight flex flex-col md:justify-end min-h-0">
          <template v-if="parsedLyrics.length === 0">
            <!-- 无歌词（B站 / SoundCloud / YouTube 均无歌词）：不留空白，改显示可核对的曲目事实 -->
            <div v-if="player.nowPlaying" class="w-full font-mono text-[10px]">
              <div
                  v-for="fact in trackFacts"
                  :key="fact.k"
                  class="flex items-baseline justify-between gap-3 border-b border-medical-200/60 py-0.5 last:border-0"
              >
                <span class="tracking-[0.12em] text-medical-500">{{ fact.k }}</span>
                <span class="truncate text-medical-800">{{ fact.v }}</span>
              </div>
            </div>
            <div v-else class="opacity-70 flex items-center justify-center md:justify-start text-medical-500">
              <span class="text-accent-text mr-2 text-[10px]">></span>IDLE · NO TRACK
            </div>
          </template>
          <div
              v-else
              v-for="(line, i) in activeLines"
              :key="line.time"
              class="transition-all duration-300 flex items-center md:justify-start justify-center"
              :class="i === activeLines.length - 1 ? 'opacity-100 text-medical-900 font-bold' : 'opacity-100 text-medical-500'"
          >
            <span class="hidden md:inline text-accent-text mr-2 text-[10px]" :class="{'animate-pulse': i === activeLines.length - 1}">></span>
            <span :class="{'bg-ink text-ink-fg px-1': i === activeLines.length - 1 && isMobile}">
                     {{ line.text }}
            </span>
          </div>
        </div>
      </div>


    </div>

    <!-- LAYER 2.5: live chat danmaku. It is visual-only and never blocks playback controls. -->
    <div v-show="!wallpaper.active" aria-hidden="true" class="absolute inset-0 z-20 overflow-hidden pointer-events-none">
      <!-- 统一单侧弹出：原 lane%5 对双轨渲染导致 3/5 的弹幕被静默丢弃 -->
      <TransitionGroup name="danmaku" tag="div" class="danmaku-lane left-[4%] md:left-[8%]">
        <div v-for="message in danmakuMessages" :key="message.instanceId" class="danmaku-item max-w-[38vw] md:max-w-[30vw] truncate rounded-full border border-white/50 bg-scrim/75 px-3 py-1.5 text-xs text-white shadow-lg backdrop-blur-sm">
          <span class="mr-1.5 text-accent font-bold">{{ userStore.resolveName(message.userId, message.userName) }}</span>{{ message.content }}
        </div>
      </TransitionGroup>
    </div>

    <!-- LAYER 3: 核心实体层 (封面) -->
    <div class="relative z-30 flex items-center justify-center pointer-events-auto">
      <div class="relative">
        <div v-if="player.nowPlaying?.enqueuedById" class="absolute -top-5 right-0 text-[10px] font-mono text-accent-text flex items-center gap-2 z-20 select-none">
          <span>REQ_BY</span>
          <span class="font-bold text-medical-600 border-b border-medical-300 leading-tight">
            {{ userStore.resolveName(player.nowPlaying.enqueuedById, player.nowPlaying.enqueuedByName) }}
          </span>
        </div>

        <button
            id="tutorial-like"
            ref="coverBoxRef"
            type="button"
            class="studio-cover relative w-64 h-64 md:w-[clamp(196px,26vh,288px)] md:h-[clamp(196px,26vh,288px)] bg-medical-50 chamfer-br flex items-center justify-center overflow-hidden transition-all duration-500 cursor-pointer border border-surface-1 shadow-2xl"
            :class="[
                 // 仅保留暂停时的缩放/灰度
                 player.isPaused ? 'scale-95 grayscale' : 'scale-100',
                  'cursor-pointer'
             ]"
            :aria-label="!player.nowPlaying ? '当前没有歌曲' : (hasLiked ? '已点赞，再点一次再次点赞' : '为当前歌曲点赞')"
            :aria-pressed="!!hasLiked"
            :disabled="!player.nowPlaying"
            @mouseenter="!isMobile && player.nowPlaying && (isHovering = true)"
            @mouseleave="!isMobile && (isHovering = false)"
            @click="handleCoverClick"
        >
          <!-- 取流中：保留封面，只在底边显示状态灯与细刻度，避免整块遮罩 -->
          <div v-if="player.isLoading" class="absolute inset-x-0 bottom-0 z-50 bg-scrim/80 px-2 pb-1.5 pt-1 text-white">
            <div class="flex items-center gap-1.5 font-mono text-[9px] tracking-[0.16em]">
              <SignalLight active tick />
              <span class="truncate">FETCHING_AUDIO...</span>
            </div>
            <SignalRail active variant="sweep" class="mt-1" />
          </div>

          <!-- [MODIFIED START] 交互遮罩层：全息HUD风格 -->
          <Transition
              enter-active-class="transition-all duration-300 ease-out"
              enter-from-class="opacity-0 scale-90"
              enter-to-class="opacity-100 scale-100"
              leave-active-class="transition-all duration-300 ease-in"
              leave-from-class="opacity-100 scale-100"
              leave-to-class="opacity-0 scale-95"
          >
            <div
                v-if="player.nowPlaying && (isBursting || isHovering)"
                class="absolute inset-0 z-40 flex items-center justify-center select-none"
                :class="[
                    // 已点赞状态下，只显示极淡的角落标记，不遮挡封面
                    // 交互或爆发时，增加暗色扫描背景
                    (isBursting || isHovering) ? 'bg-scrim/65' : ''
                ]"
            >
              <!-- 1. 动态网格背景 (仅在交互时显示) -->
              <div class="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.1)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.1)_1px,transparent_1px)] bg-[size:20px_20px] opacity-20"></div>

              <!-- 2. 四角瞄准器 (HUD) -->
              <div class="absolute top-2 left-2 w-2 h-2 border-t border-l border-white/50 transition-all duration-300" :class="isBursting ? 'w-4 h-4 border-accent' : ''"></div>
              <div class="absolute top-2 right-2 w-2 h-2 border-t border-r border-white/50 transition-all duration-300" :class="isBursting ? 'w-4 h-4 border-accent' : ''"></div>
              <div class="absolute bottom-2 left-2 w-2 h-2 border-b border-l border-white/50 transition-all duration-300" :class="isBursting ? 'w-4 h-4 border-accent' : ''"></div>
              <div class="absolute bottom-2 right-2 w-2 h-2 border-b border-r border-white/50 transition-all duration-300" :class="isBursting ? 'w-4 h-4 border-accent' : ''"></div>

              <!-- 3. 中央核心交互区 -->
              <div class="relative flex flex-col items-center justify-center gap-2 group">

                <!-- [MODIFIED START] 爆发动画：方形扩散 (去掉 rounded-full, 增加 border) -->
                <!-- -inset-6 确保方形初始大小包裹住文字和图标 -->
                <div v-if="isBursting" class="absolute -inset-6 border border-accent bg-accent/20 animate-ping duration-700 z-0"></div>
                <!-- [MODIFIED END] -->

                <!-- 图标逻辑: 闪电 -->
                <div
                    class="relative transition-all duration-300 transform z-10"
                    :class="[
                      isBursting ? 'scale-125 text-accent-text drop-shadow-[0_0_15px_rgb(var(--accent))]' :
                       'text-white scale-100 group-hover:scale-110 group-hover:text-white'
                  ]"
                >
                  <Activity
                      v-if="isHovering && !isBursting"
                      class="w-10 h-10 animate-pulse"
                  />

                  <Zap v-else class="w-10 h-10" :class="isBursting ? 'fill-current stroke-none' : ''" />
                </div>


                <!-- 状态文字 -->
                <div class="flex items-center gap-1 font-mono text-[10px] tracking-[0.2em] transition-colors duration-300"
                     :class="isBursting ? 'text-accent-text' : 'text-white'"
                >
                  <span v-if="isBursting">INJECTING...</span>
                  <span v-else>REACT_TO_BEAT</span>
                </div>
              </div>
            </div>
          </Transition>

          <img v-if="currentCover" :src="currentCover" alt="" class="absolute inset-0 w-full h-full object-cover opacity-80" :class="player.isPaused ? '' : 'animate-[pulse_4s_ease-in-out_infinite]'" />
          <div v-else class="flex flex-col items-center text-medical-500">
            <div class="w-16 h-16 border-2 border-medical-300 mb-2 rotate-45"></div>
            <span class="font-mono text-xs tracking-widest">NO MEDIA</span>
          </div>
          <div class="absolute inset-0 bg-[url('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAADCAYAAABS3WWCAAAAE0lEQVQYV2NkYGD4zwABjFAQAwBATgMJy2B8NAAAAABJRU5ErkJggg==')] opacity-20 pointer-events-none z-20"></div>

          <!-- 状态标签：悬停或点赞时隐藏 -->
          <div
              class="absolute top-0 left-0 z-50 px-3 py-1 font-mono text-xs font-bold chamfer-br transition-colors duration-300 bg-scrim/80 backdrop-blur-sm text-white"
          >
            {{ !player.nowPlaying ? 'IDLE' : (player.isPaused ? 'PAUSED' : 'PLAYING') }}
          </div>
        </button>
      </div>
      <div v-if="wallpaper.active && player.nowPlaying" class="wallpaper-track px-4 text-center">
        <h2 class="line-clamp-2 text-[clamp(1.25rem,3vmin,2.25rem)] font-bold leading-tight text-medical-900">{{ player.nowPlaying.music.name }}</h2>
        <p class="mt-1 truncate text-sm text-medical-600">{{ player.nowPlaying.music.artists.join(' / ') }}</p>
      </div>
    </div>
    </div>
    <!-- 右侧：音频遥测（真实测量；B1 三频段电平 + B4 带时间戳的滚动日志） -->
    <div v-if="!isBedsideWallpaper && (!isMobile || wallpaper.active)" class="console-telemetry absolute bottom-8 right-8 z-20 w-[240px] select-none font-mono text-[10px] text-medical-500 pointer-events-none" aria-label="音量计">
      <div class="absolute inset-0 bg-medical-50/72 chamfer-tl"></div>
      <!-- 屏读摘要：视觉面板是装饰，但「音频是否在跑」是唯一可信状态，2 秒低频播报一次 -->
      <span ref="srRef" role="status" aria-live="polite" class="sr-only"></span>
      <div ref="telemetryRef" aria-hidden="true" class="relative flex flex-col gap-1 px-2 py-1.5">
        <div class="flex items-baseline justify-between tracking-[0.18em] text-medical-500">
          <span>AUDIO_TELEMETRY</span>
          <span class="text-[9px]">REL dB</span>
        </div>

        <div v-for="band in telemetryBands" :key="band.key" :data-band="band.key" class="flex items-center gap-2">
          <span class="w-8 shrink-0 text-[9px] tracking-[0.12em]">{{ band.label }}</span>
          <span class="relative h-1.5 flex-1 overflow-hidden bg-medical-200/70">
            <span class="telem-bar"></span>
            <span class="telem-peak"></span>
          </span>
          <span class="telem-value w-10 shrink-0 text-right text-[10.5px] tabular-nums text-medical-800">---</span>
        </div>

        <div class="flex items-baseline justify-between border-t border-medical-200/60 pt-1 tabular-nums text-medical-600">
          <span>CREST <span data-meta="crest">0.0</span></span>
          <span>PEAK <span data-meta="peak">0.0</span></span>
          <span>RMS <span data-meta="rms">0.0</span></span>
          <span data-meta="clip" class="text-danger" style="visibility: hidden">CLIP!</span>
        </div>

        <div class="space-y-0.5 pt-0.5 text-[8.5px] leading-tight tabular-nums">
          <div data-line></div>
          <div data-line></div>
          <div data-line></div>
        </div>

        <div data-meta="link" class="pt-0.5 text-[9px] text-medical-500">LINK SEARCHING · QUEUE 0</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, computed, watch, nextTick } from 'vue';
import { usePlayerStore } from '../stores/player';
import { useUserStore } from '../stores/user';
import { useWallpaperStore } from '../stores/wallpaper.js';
import {useEventListener, useWindowSize} from '@vueuse/core';
import { parseLyrics } from '../utils/parser';
import { AudioVisualizer } from '../logic/AudioVisualizer';
import { SpectralWordmark } from '../logic/SpectralWordmark.js';
import { globalGate } from '../logic/Glitch.js';
import { fidelity } from '../logic/Fidelity.js';
import { AudioTelemetry } from '../logic/AudioTelemetry.js';
import { PointLights } from '../logic/PointLights.js';
import { useUiStore } from '../stores/ui';
import CoverImage from './CoverImage.vue';
import SignalLight from './SignalLight.vue';
import SignalRail from './SignalRail.vue';
import { formatDuration as formatTrackDuration, PLATFORM_LABEL } from '../logic/searchMerge.js';
import { formatDuration } from '../utils/format';
import { isVoteActive, skipButtonLabel, voteBadge, voteCountdown } from '../logic/voteUi';
import { isBedsideWallpaperViewport, bedsideRingCoverBasis } from '../logic/bedsideLayout.js';
import { Activity, Zap, Play, Pause, SkipForward, Volume2, Volume1, VolumeX, Lock, X } from 'lucide-vue-next';

const userStore = useUserStore();
const player = usePlayerStore();
const wallpaper = useWallpaperStore();
const uiStore = useUiStore();
const canvasRef = ref(null);
const wordRef = ref(null);
const lightsRef = ref(null);
const telemetryRef = ref(null);
const srRef = ref(null);
const telemetry = new AudioTelemetry();
const telemetryBands = [
  { key: 'low', label: 'LOW' },
  { key: 'mid', label: 'MID' },
  { key: 'high', label: 'HIGH' }
];
const wordmark = new SpectralWordmark();
const lights = new PointLights();
const wordLetters = computed(() => Array.from((uiStore.backWords || 'MUSIC PARTY').toUpperCase()));
const coverBoxRef = ref(null);
const currentCover = computed(() => player.nowPlaying?.music.coverUrl);
const { width, height } = useWindowSize();
const coarsePointer = ref(typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)')?.matches);
const isMobile = computed(() => width.value < 768);
const isBedsideWallpaper = computed(() => isBedsideWallpaperViewport({
  wallpaperActive: wallpaper.active,
  width: width.value,
  height: height.value,
  coarsePointer: coarsePointer.value
}));

const bedsideProgressPercent = computed(() => {
  const dur = player.nowPlaying?.music?.duration || 0;
  if (!dur) return 0;
  return Math.min(100, (player.localProgress / dur) * 100);
});

const lastBedsideVolume = ref(0.5);
const toggleBedsideMute = () => {
  if (uiStore.volume > 0) {
    lastBedsideVolume.value = uiStore.volume;
    uiStore.setVolume(0);
  } else {
    uiStore.setVolume(lastBedsideVolume.value > 0 ? lastBedsideVolume.value : 0.5);
  }
};

const canVote = computed(() => {
  if (!player.nowPlaying || userStore.isGuest) return false;
  return player.nowPlaying.enqueuedById !== userStore.userToken;
});
const waitTimeLeft = computed(() => {
  if (!player.isVoteSkipEnabled || !player.nowPlaying) return 0;
  const elapsedSec = Math.floor(player.localProgress / 1000);
  return Math.max(0, player.voteSkipWaitTime - elapsedSec);
});
const isSkipDisabled = computed(() => {
  if (player.isSkipLocked) return true;
  if (player.isVoteSkipEnabled) {
    if (!canVote.value) return false;
    return waitTimeLeft.value > 0;
  }
  return false;
});
const voteActive = computed(() => isVoteActive({
  enabled: player.isVoteSkipEnabled,
  canVote: canVote.value,
  hasVoted: player.hasVoted
}));
const skipBtnTitle = computed(() => skipButtonLabel({
  locked: player.isSkipLocked,
  enabled: player.isVoteSkipEnabled,
  canVote: canVote.value,
  waitSeconds: waitTimeLeft.value,
  votes: player.currentVotes,
  eligible: player.eligibleUsers,
  hasVoted: player.hasVoted
}));
const voteBadgeText = computed(() => voteBadge({
  enabled: player.isVoteSkipEnabled,
  canVote: canVote.value,
  votes: player.currentVotes,
  eligible: player.eligibleUsers
}));
const voteCountdownText = computed(() => voteCountdown({
  enabled: player.isVoteSkipEnabled,
  canVote: canVote.value,
  waitSeconds: waitTimeLeft.value
}));

// 无歌词时（B站 / SoundCloud / YouTube）不留空白：显示可核对的曲目事实，
// 同时把「解析/缓存/队列」这些真实状态露出来。
const trackFacts = computed(() => {
  const np = player.nowPlaying;
  if (!np?.music) return [];
  const music = np.music;
  const item = player.queue.find(
      (entry) => entry.music?.id === music.id && entry.music?.platform === music.platform
  );
  const pipeline = item?.status === 'READY' ? 'READY'
      : item?.status === 'FAILED' ? 'FAILED'
          : item ? 'RESOLVING' : 'ON AIR';
  return [
    { k: 'SOURCE', v: PLATFORM_LABEL[music.platform] || music.platform || '—' },
    { k: 'LENGTH', v: music.duration > 0 ? formatTrackDuration(music.duration) : '—' },
    { k: 'REQUEST', v: userStore.resolveName(np.enqueuedById, np.enqueuedByName) },
    { k: 'PIPELINE', v: pipeline },
    { k: 'QUEUE', v: `${player.queue.length} TRACKS` }
  ];
});

// === 交互逻辑 ===
const isHovering = ref(false);       // PC Hover
const isBursting = ref(false);       // 爆发状态（本地+广播）


const hasLiked = computed(() => {
  return player.nowPlaying?.likedUserIds?.includes(userStore.userToken);
});

const likeCount = computed(() => player.nowPlaying?.likedUserIds?.length || 0);

const metaLine = computed(() => {
  const np = player.nowPlaying;
  if (!np?.music) return '';
  const platform = PLATFORM_LABEL[np.music.platform] || np.music.platform || '';
  const length = np.music.duration > 0 ? formatTrackDuration(np.music.duration) : '';
  return [platform, length, `${player.queue.length} TRACKS`].filter(Boolean).join(' · ');
});

const mobileFacts = computed(() => trackFacts.value.filter((fact) => fact.k !== 'REQUEST'));

const mobileCurrentLine = computed(() => {
  if (!parsedLyrics.value.length) return '';
  const idx = currentLineIndex.value;
  return (idx < 0 ? parsedLyrics.value[0] : parsedLyrics.value[idx])?.text || '';
});

const mobileNextLine = computed(() => {
  if (!parsedLyrics.value.length) return '';
  const idx = Math.max(0, currentLineIndex.value);
  return parsedLyrics.value[idx + 1]?.text || '';
});

const danmakuMessages = ref([]);
const danmakuTimers = new Set();

const enqueueDanmaku = (event) => {
  const message = event.detail;
  if (message?.type !== 'CHAT') return;

  const instanceId = `${message.id}-${Date.now()}`;
  danmakuMessages.value.push({ ...message, instanceId });
  const timer = setTimeout(() => {
    danmakuMessages.value = danmakuMessages.value.filter(item => item.instanceId !== instanceId);
    danmakuTimers.delete(timer);
  }, 7200);
  danmakuTimers.add(timer);
};


// 特效冷却 (本地)
const EFFECT_COOLDOWN = 1000;
let lastEffectTime = 0;

const handleCoverClick = () => {
  if (!player.nowPlaying) return;
  // 移动端封面本身就是点赞按钮（下方还有可见的「点赞」），单击即赞；
  // 旧的「第一次点选中、第二次确认」在触屏上没有提示，等于不可发现。
  confirmLike();
};

const confirmLike = () => {
  player.sendLike();
  triggerBurst(); // 本地先爆发一次，提升手感
};

const triggerBurst = () => {
  const now = Date.now();
  if (now - lastEffectTime < EFFECT_COOLDOWN) return;
  lastEffectTime = now;

  isBursting.value = true;
  visualizer.impulse(); // 触发 Canvas 圆环爆发
  wordmark.pulse(1);    // 频谱字标同步提亮（参与者的动作要看得见）
  lights.pulse(1);      // 点光源同源一闪
  setTimeout(() => {
    isBursting.value = false;
  }, 500); // 边框高亮持续 0.5s
};

// === 歌词逻辑 ===
const parsedLyrics = ref([]);
const currentLineIndex = ref(-1);

const activeLines = computed(() => {
  const idx = currentLineIndex.value;
  if (parsedLyrics.value.length === 0) return [];
  const historyCount = isMobile.value ? 5 : 10;
  const start = Math.max(0, idx - historyCount);
  const end = Math.min(parsedLyrics.value.length, idx + 1);
  if (idx === -1) return parsedLyrics.value.slice(0, 3);
  return parsedLyrics.value.slice(start, end);
});


watch(() => player.lyricText, (newVal) => {
  parsedLyrics.value = parseLyrics(newVal);
  currentLineIndex.value = -1;
});

// === 系统日志逻辑 (Realtime) ===
let updateInterval;

const visualizer = new AudioVisualizer();
let resizeObserver = null;
const isVisualizerActive = computed(() => !!player.nowPlaying && !player.isPaused);

// 画布 CSS 尺寸变化（断点/旋屏/侧栏收合）时重设内部分辨率与环场几何。
// 画布恒为「容器内最大正方形」（封顶 1000px），由 JS 定尺寸而非 CSS aspect-ratio，
// 免短容器把方格压成矩形（矩形画布会把圆环画成椭圆）。
const refreshVisualizerMetrics = () => {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const host = canvas.parentElement;
  if (host) {
    const size = Math.max(200, Math.min(host.clientWidth, host.clientHeight, 1000));
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
  }
  visualizer.fitResolution();
  const coverBasis = isBedsideWallpaper.value && host
    ? bedsideRingCoverBasis(host.clientWidth, host.clientHeight)
    : (coverBoxRef.value?.offsetWidth || 0);
  visualizer.layoutRings(coverBasis);
};

// 监听状态变化以控制 Visualizer
watch(isVisualizerActive, (active) => {
  visualizer.setPlaying(active);
});

// G5：缓冲开始的那一下，只冻住环场，让点光源继续走——短暂的时间错位
watch(() => player.isBuffering, (v) => {
  if (v) visualizer.hold(110);
});

// --- A：遥测抖动（仅真实事件触发；与标题解码共用闸门，全局同时只允许一次）---
// kind: 'update'（换曲等常态更新）| 'fault'（错误/断连）——色差只留给 fault。
const telemetryGlitch = (kind = 'update') => {
  if (!globalGate.take()) return;
  const block = telemetryRef.value;
  if (!block) return;

  // 幅度由「保真度」决定：健康时 1px，最差 ~1.8x。同一个动画只靠幅度表达严重程度。
  const amp = fidelity.amplify();
  block.style.setProperty('--ga', `${(1.4 * amp).toFixed(2)}px`);
  const cls = kind === 'fault' ? 'is-faulting' : 'is-glitching';
  block.classList.add(cls);

  // 单字符损坏：只在读数行/状态行上动手，避免破坏电平条；保真度低时坏 2 个字符
  const lines = block.querySelectorAll('[data-line], [data-meta="link"]');
  const line = lines[Math.floor(Math.random() * Math.max(1, lines.length))];
  if (line) {
    const original = line.textContent;
    const count = fidelity.value < 0.6 ? 2 : 1;
    const out = original.split('');
    let done = 0;
    while (done < count) {
      const idx = Math.floor(Math.random() * Math.max(1, out.length));
      if (out[idx] === ' ' || out[idx] === '█') continue;
      out[idx] = '█';
      done++;
    }
    line.textContent = out.join('');
    setTimeout(() => { line.textContent = original; }, 90);
  }
  setTimeout(() => block.classList.remove(cls), 190);
};

watch(() => player.nowPlaying?.music?.id, (next, prev) => {
  if (prev && next && next !== prev) telemetryGlitch('update');
});
watch(() => player.isErrorState, (v) => { if (v) { fidelity.noteFailure(); telemetryGlitch('fault'); } });
watch(() => player.connected, (v, prev) => { if (prev === true && v === false) { fidelity.noteFailure(); telemetryGlitch('fault'); } });

// 房间参与度：有人点歌 → 频谱字标基调轻微抬升（参与者的动作要能在背景上看见）
watch(() => player.queue.length, (next, prev) => {
  if (next > prev) {
    wordmark.bumpCrowd(0.45);
    lights.bumpCrowd(0.45);
  }
});

// 字标内容可被设置更改：重建字母后重新量测
watch(wordLetters, async () => {
  await nextTick();
  wordmark.remeasure();
});

watch([telemetryRef, srRef], ([root, summary]) => telemetry.attach(root, summary), { flush: 'post' });

// The desktop v-else branch replaces these nodes on every mobile breakpoint
// crossing without remounting CenterConsole. Own resources by node identity,
// not just by this component's first onMounted.
//
// The cover is observed alongside the canvas because wallpaper mode resizes it
// over a 500ms transition and layoutRings() derives the ring geometry from the
// cover's width. Watching only the canvas froze that geometry at the
// pre-transition size, so after switching modes the rings no longer matched the
// cover until some unrelated resize happened to re-run the layout.
watch(canvasRef, (canvas) => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  visualizer.unmount();
  if (!canvas) return;
  visualizer.mount(canvas);
  visualizer.setPlaying(isVisualizerActive.value);
  refreshVisualizerMetrics();
  if (typeof ResizeObserver !== 'function') return;
  resizeObserver = new ResizeObserver(() => refreshVisualizerMetrics());
  resizeObserver.observe(canvas.parentElement || canvas);
  if (coverBoxRef.value) resizeObserver.observe(coverBoxRef.value);
}, { flush: 'post' });

// The cover node is recreated when the layout switches between mobile and
// desktop, so the observer has to be re-pointed at the new element.
watch(coverBoxRef, (cover) => {
  if (!cover || !resizeObserver) return;
  resizeObserver.observe(cover);
}, { flush: 'post' });

watch(lightsRef, (canvas) => {
  lights.unmount();
  if (canvas) lights.mount(canvas);
}, { flush: 'post' });

watch(isBedsideWallpaper, async () => {
  await nextTick();
  refreshVisualizerMetrics();
});

watch(wordRef, (root) => {
  if (!root) wordmark.unmount();
  else wordmark.attach(root);
}, { flush: 'post' });

onMounted(() => {
  // 2. 监听全局自定义事件
  useEventListener(window, 'resize', refreshVisualizerMetrics);
  useEventListener(window, 'player:like', () => triggerBurst());
  useEventListener(window, 'music-party:spectrum', (event) => {
    visualizer.setSpectrum(event.detail);
    wordmark.setSpectrum(event.detail);
    lights.setSpectrum(event.detail);
    telemetry.setSpectrum(event.detail);
  });
  useEventListener(window, 'music-party:chat-message', enqueueDanmaku);

  // 3. 启动高频更新循环 (歌词进度 & 视觉同步)
  updateInterval = setInterval(() => {
    // 歌词进度更新
    if (player.nowPlaying && !player.isPaused && parsedLyrics.value.length > 0) {
      const currentTime = player.getCurrentProgress();
      let activeIdx = -1;
      for (let i = 0; i < parsedLyrics.value.length; i++) {
        if (currentTime >= parsedLyrics.value[i].time) activeIdx = i;
        else break;
      }
      if (activeIdx !== currentLineIndex.value) currentLineIndex.value = activeIdx;
    }
    // 音频遥测：内部节流到 12.5Hz；无频谱时电平自然回落
    telemetry.setState({ connected: player.connected, queue: player.queue.length });
    fidelity.setState({ connected: player.connected, buffering: !!player.isBuffering }).update();
    telemetry.tick();
  }, 100);

  // 初始化歌词
  if (player.lyricText) parsedLyrics.value = parseLyrics(player.lyricText);
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  wordmark.unmount();
  lights.unmount();
  visualizer.unmount();
  clearInterval(updateInterval);
  danmakuTimers.forEach(clearTimeout);
});
</script>

<style scoped>
.wallpaper-console { --wallpaper-cover-size: clamp(8rem, 46vmin, 32rem); }
.wallpaper-console .studio-cover { width: var(--wallpaper-cover-size); height: auto; aspect-ratio: 1; }
.wallpaper-console:not(.wallpaper-console-compact) :is(.console-lyrics, .console-telemetry) {
  max-width: calc((100% - var(--wallpaper-cover-size)) / 2 - 3rem);
}
.wallpaper-console-compact { display: grid; grid-template-rows: minmax(0, 1fr) auto; }
.wallpaper-console-compact .console-telemetry {
  position: relative;
  inset: auto;
  width: min(20rem, calc(100% - 1.5rem));
  margin: 0 auto .75rem;
}
.wallpaper-track { position: absolute; top: calc(100% + clamp(.75rem, 2.5vmin, 1.5rem)); width: var(--wallpaper-cover-size); }
@media (max-width: 767px) {
  .wallpaper-console .mobile-cover { max-width: min(72vw, 43dvh, 20rem); }
}

.danmaku-lane {
  position: absolute;
  bottom: 12%;
  display: flex;
  max-height: 72%;
  flex-direction: column-reverse;
  align-items: flex-start;
  gap: 10px;
}
/* A：遥测抖动——切片位移 + 轻 RGB 分离；170ms、离散步进；只在故障/断连时触发 */
/* 常态更新：只有切片位移，幅度由 --ga 给出（保真度越低越大） */
.is-glitching { animation: telemetry-slice 170ms steps(1, end) 1 both; }
@keyframes telemetry-slice {
  0% { transform: none; clip-path: none; }
  18% { transform: translateX(calc(-1 * var(--ga, 1.4px))); clip-path: inset(12% 0 58% 0); }
  38% { transform: translateX(var(--ga, 1.4px)); clip-path: inset(60% 0 14% 0); }
  60% { transform: translateX(calc(-0.66 * var(--ga, 1.4px))); clip-path: inset(34% 0 42% 0); }
  80% { transform: translateX(calc(0.66 * var(--ga, 1.4px))); clip-path: none; }
  100% { transform: none; clip-path: none; }
}
/* 故障专属：色差分离只允许出现在错误/断连——它是「坏了」的信号，不是通用特效 */
.is-faulting { animation: telemetry-fault 190ms steps(1, end) 1 both; }
@keyframes telemetry-fault {
  0% { transform: none; clip-path: none; text-shadow: none; }
  18% { transform: translateX(calc(-1 * var(--ga, 1.4px))); clip-path: inset(12% 0 58% 0);
        text-shadow: 1px 0 rgb(var(--accent) / 0.45), -1px 0 rgb(var(--accent-glow) / 0.3); }
  38% { transform: translateX(var(--ga, 1.4px)); clip-path: inset(60% 0 14% 0);
        text-shadow: -1px 0 rgb(var(--accent) / 0.45), 1px 0 rgb(var(--accent-glow) / 0.3); }
  60% { transform: translateX(calc(-0.66 * var(--ga, 1.4px))); clip-path: inset(34% 0 42% 0); text-shadow: none; }
  80% { transform: none; clip-path: none; }
  100% { transform: none; clip-path: none; }
}
/* 音频遥测：条用 transform（免重排），峰值保持用 1px 竖线 */
.telem-bar {
  position: absolute;
  inset: 0;
  transform-origin: left center;
  transform: scaleX(0);
  background: rgb(var(--accent));
  opacity: 0.85;
  /* 数据 12.5Hz，补齐到下一帧的平滑插值；纯合成层，成本很低 */
  transition: transform 90ms linear;
}
.telem-peak {
  position: absolute;
  top: -1px;
  bottom: -1px;
  left: 0;
  width: 1px;
  background: rgb(var(--medical-900) / 0.45);
  transition: left 90ms linear;
}
.spectral-word { display: flex; align-items: center; justify-content: center; }
.spectral-letter { display: inline-block; transform-origin: center; color: rgb(var(--medical-200)); opacity: .34; }
.danmaku-item { animation: danmaku-life 7.2s linear both; }
@keyframes danmaku-life {
  0% { transform: translateY(22px); opacity: 0; }
  10% { opacity: 1; }
  78% { opacity: 1; }
  100% { transform: translateY(-150px); opacity: 0; }
}
/* 环境光（时频谱）为画布层，样式已在模板内联，无需额外规则。 */
</style>
