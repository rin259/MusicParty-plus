// ... existing code ...
<template>
  <div
      class="relative w-full h-full"
      :class="{
          // 手机竖屏普通模式要让内容自己滚：根节点若锁 overflow-hidden，
          // 只会把歌词/队列裁掉，内层那个 overflow-y-auto 根本收不到溢出。
          'overflow-y-auto mp-scroll overscroll-contain': isMobile && !wallpaper.active,
          'overflow-hidden': !isMobile || wallpaper.active,
          'wallpaper-console-compact': isPortraitWallpaper,
          'bedside-console': isBedside
      }"
  >

    <!-- 横屏/宽屏沉浸模式（Bedside Mode）：所有设备在沉浸模式且宽高比 >= 0.8 时生效 -->
    <div v-if="isBedside" ref="bedsideStageRef" class="bedside-stage relative h-full w-full overflow-hidden">
      <!-- LAYER 0: 继承方格网格与可视化点光源，不显示 MUSIC PARTY 字标 -->
      <div class="pointer-events-none absolute inset-0 z-0">
        <canvas ref="lightsRef" aria-hidden="true" class="absolute inset-0 h-full w-full"></canvas>
        <div class="absolute inset-0 bg-[linear-gradient(rgb(var(--medical-900)/0.04)_1px,transparent_1px),linear-gradient(90deg,rgb(var(--medical-900)/0.04)_1px,transparent_1px)] bg-[size:40px_40px]"></div>
      </div>

      <!-- LAYER 1: 声波圆弧（继承 AudioVisualizer，按 SVG 渐进间隔与左侧圆心排版） -->
      <div class="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        <canvas
            ref="canvasRef"
            width="1200"
            height="1200"
            class="absolute -translate-x-1/2 -translate-y-1/2"
            :style="bedsideCanvasStyle"
        ></canvas>
      </div>

      <!-- LAYER 2: 右侧全高沉浸歌词（Spicy Lyrics Bloom 动效 + 随左侧圆环曲率前移） -->
      <div
          ref="bedsideLyricPaneRef"
          class="bedside-lyric-pane pointer-events-none absolute inset-y-0 z-20 right-[max(1rem,var(--inset-right))]"
      >
        <BedsideLyrics
            v-if="parsedLyrics.length"
            :lines="parsedLyrics"
            :active-index="currentLineIndex"
            :track-key="player.nowPlaying?.music?.id || ''"
            :arc-radius="bedsideArcRadius"
            :max-arc-shift="bedsideMaxArcShift"
            :get-progress="getLyricProgressMs"
            :progress-ms="playbackTimeMs"
            :is-paused="player.isPaused"
        />
        <div v-else class="flex h-full items-center pl-10 pr-4 font-mono">
          <div v-if="player.nowPlaying" class="w-full max-w-sm">
            <div class="mb-2 border-b border-accent/30 pb-1 text-[10px] tracking-widest text-accent-text">
              TRACK_DATA · NO LYRIC
            </div>
            <div
                v-for="fact in trackFacts"
                :key="fact.k"
                class="flex items-baseline justify-between gap-3 border-b border-medical-200/60 py-1 text-[11px] last:border-0"
            >
              <span class="tracking-[0.12em] text-medical-500">{{ fact.k }}</span>
              <span class="truncate text-medical-800">{{ fact.v }}</span>
            </div>
          </div>
          <div v-else class="flex items-center text-xs text-medical-500 opacity-75">
            <span class="mr-2 text-[10px] text-accent-text">&gt;</span>IDLE · NO TRACK
          </div>
        </div>
      </div>

      <!-- LAYER 3: 左侧主控列（顶部标题/点歌 + 复用封面 + 底部精简播控） -->
      <div class="bedside-left-col absolute top-1/2 z-30 flex -translate-y-1/2 flex-col">
        <!-- 顶部信息与点歌入口（与封面左右边沿对齐；标题行与歌手/点歌人行独立排版，按钮固定最小胶囊尺寸，不随 REQ_BY 长度变化） -->
        <div class="mb-2 flex w-full flex-col gap-1">
          <div class="flex w-full items-center gap-2.5">
            <BedsideMarquee
                tag="h2"
                :text="player.nowPlaying?.music.name || '系统待机'"
                text-class="text-[clamp(1.05rem,min(3.6dvh,3.1vw),2rem)] font-bold leading-tight tracking-tight text-medical-900"
                class="bedside-title-marquee min-w-0 flex-1"
            />
            <button
                type="button"
                data-bedside-interactive
                @click="$emit('search')"
                class="bedside-add-btn flex min-h-9 min-w-[6.5rem] shrink-0 items-center justify-center rounded-full bg-accent px-4 text-xs font-bold text-accent-fg shadow-sm transition-colors hover:bg-accent-hover whitespace-nowrap"
            >
              添加歌曲
            </button>
          </div>
          <div class="flex w-full items-end gap-2.5">
            <BedsideMarquee
                tag="p"
                :text="player.nowPlaying?.music.artists?.join(', ') || '选择一首歌，或者等下一首'"
                text-class="text-[clamp(0.68rem,min(2dvh,1.8vw),1rem)] leading-tight text-medical-500"
                class="bedside-artist-marquee min-w-0 flex-1"
            />
            <div
                v-if="player.nowPlaying?.enqueuedById"
                class="bedside-req-by shrink-0 translate-y-[1px] max-w-[min(11rem,48%)] truncate text-right font-mono text-[clamp(0.5rem,1.45dvh,0.72rem)] leading-tight text-medical-500"
            >
              REQ_BY {{ userStore.resolveName(player.nowPlaying.enqueuedById, player.nowPlaying.enqueuedByName) }}
            </div>
          </div>
        </div>

        <!-- 中部：完全复用 StudioCover（缺角、PLAYING 标签、点赞与爆发效果） -->
        <StudioCover
            ref="coverBoxRef"
            cover-class="w-full aspect-square"
            :is-hovering="!isMobile && isHovering"
            :is-bursting="isBursting"
            :has-liked="hasLiked"
            :allow-hover="!isMobile"
            :interactive-attr="true"
            @hover-change="v => (isHovering = v)"
            @like="handleCoverClick"
        />

        <!-- 底部：复用 PlayerControl bedside 变体（无框暂停/播放 + 切歌 + 音量滑块与百分比） -->
        <PlayerControl variant="bedside" class="mt-2.5" />
      </div>
    </div>

    <!-- 竖屏/移动端：独立纵向流式布局（普通模式下 width < 768，或沉浸模式下宽高比 < 0.8）。
         桌面那套绝对定位的歌词/遥测/封面在窄屏或竖屏沉浸下会互相压叠，改为封面 → 标题 → 歌词/曲目信息的自然顺序，内容可滚动。 -->
    <div v-else-if="isPortraitLayout" class="relative h-full overflow-y-auto mp-scroll">
      <div v-if="wallpaper.active" aria-hidden="true" class="pointer-events-none absolute inset-0 opacity-40">
        <div class="absolute inset-0 bg-[linear-gradient(rgb(var(--medical-900)/0.04)_1px,transparent_1px),linear-gradient(90deg,rgb(var(--medical-900)/0.04)_1px,transparent_1px)] bg-[size:32px_32px]"></div>
      </div>

      <div class="relative z-10 flex min-h-full flex-col">
      <div class="mx-auto my-auto flex w-full max-w-md flex-col gap-2.5 px-4" :class="wallpaper.active ? 'pb-20 pt-3 md:pb-6' : 'portrait-deck'">

        <!-- 封面 + 点赞 -->
        <div class="mobile-cover relative mx-auto w-full max-w-[min(52vw,min(11rem,26vh))]">
          <div v-if="!wallpaper.active" aria-hidden="true" class="cover-guides">
            <i v-for="n in 4" :key="n" class="mp-cross"></i>
          </div>
          <svg v-if="!wallpaper.active && player.nowPlaying" aria-hidden="true" class="cover-dial pointer-events-none absolute text-accent" viewBox="0 0 200 200" fill="none">
            <circle cx="100" cy="100" r="94" stroke="currentColor" opacity=".28" stroke-width="5" stroke-dasharray=".8 4.2" pathLength="360" />
            <circle cx="100" cy="100" r="87" stroke="currentColor" opacity=".28" stroke-width=".8" />
            <circle v-if="player.nowPlaying.music.duration > 0" class="dial-progress" cx="100" cy="100" r="87" pathLength="100" stroke="currentColor" stroke-width="2" stroke-dasharray="100" transform="rotate(-90 100 100)" :stroke-dashoffset="100 - coverProgress" />
            <path d="M0 100h12m176 0h12M100 0v11m0 178v11" stroke="currentColor" stroke-width="1.4" />
          </svg>
          <button
              id="tutorial-like"
              type="button"
              :disabled="!player.nowPlaying"
              :aria-label="!player.nowPlaying ? '当前没有歌曲' : (hasLiked ? '已点赞，再点一次再次点赞' : '为当前歌曲点赞')"
              :aria-pressed="!!hasLiked"
              class="relative block aspect-square w-full overflow-hidden border border-surface-1 bg-medical-50 shadow-2xl chamfer-br"
              @click="handleCoverClick"
          >
            <TrackArtwork v-if="currentCover" :src="currentCover" />
            <div v-else class="absolute inset-0 flex flex-col items-center justify-center text-medical-500">
              <div class="mb-2 h-12 w-12 rotate-45 border-2 border-medical-300"></div>
              <span class="font-mono text-[10px] tracking-widest">NO MEDIA</span>
            </div>
            <div class="pointer-events-none absolute inset-0 z-10 bg-[url('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAADCAYAAABS3WWCAAAAE0lEQVQYV2NkYGD4zwABjFAQAwBATgMJy2B8NAAAAABJRU5ErkJggg==')] opacity-20"></div>
            <div class="absolute left-0 top-0 z-20 bg-scrim/80 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
              {{ !player.nowPlaying ? 'IDLE' : player.isPaused ? 'PAUSED' : 'PLAYING' }}
            </div>
            <LikeBurst v-if="isBursting" />
          </button>

          <button
              v-if="player.audioBlocked && !wallpaper.active && !uiStore.isLiteMode"
              type="button"
              class="absolute left-1/2 top-1/2 z-30 flex min-h-11 -translate-x-1/2 -translate-y-1/2 items-center gap-2 whitespace-nowrap border border-accent bg-accent px-3 font-mono text-[11px] font-bold text-accent-fg shadow-lg"
              @click.stop="$emit('resume-audio')"
          >
            <VolumeX class="h-4 w-4" />点击开启声音
          </button>

          <!-- 点赞收到封面右下角：一处就够，不再在底部重复一行 -->
          <div class="-mt-5 flex justify-end pr-2" :class="{ 'portrait-like': !wallpaper.active }">
            <button
                type="button"
                :disabled="!player.nowPlaying"
                class="z-20 flex h-11 w-11 items-center justify-center rounded-full border border-medical-200 bg-surface-1 shadow-md transition-colors active:bg-medical-100 disabled:opacity-40"
                :class="hasLiked ? 'text-accent-text' : 'text-medical-600'"
                :aria-label="hasLiked ? '已点赞，再点一次再次点赞' : '为当前歌曲点赞'"
                :aria-pressed="!!hasLiked"
                @click="confirmLike"
            >
              <Zap class="h-4 w-4" :class="hasLiked ? 'fill-accent text-accent' : ''" />
              <span v-if="likeCount" :key="likeCount" class="mp-count ml-0.5 font-mono text-[10px] font-bold">{{ likeCount }}</span>
            </button>
          </div>
        </div>

        <!-- 曲目 -->
        <div :key="player.nowPlaying?.music.id" class="mp-track-label portrait-title text-center">
          <h2 class="m-0 line-clamp-2 text-xl font-bold leading-tight tracking-tight text-medical-900">
            {{ player.nowPlaying?.music.name || '系统待机' }}
          </h2>
          <p class="mt-1 truncate text-xs text-medical-500">
            {{ player.nowPlaying?.music.artists?.join(' / ') || '选择一首歌，或者等下一首' }}
          </p>
          <div v-if="!wallpaper.active && player.nowPlaying" class="mt-2 flex items-center justify-center gap-2 text-xs text-medical-600">
            <span class="font-mono text-[11px] font-bold text-accent-text">{{ PLATFORM_LABEL[player.nowPlaying.music.platform] || player.nowPlaying.music.platform }}</span>
            <span v-if="player.nowPlaying.enqueuedById" class="max-w-[60%] truncate border-l border-medical-300 pl-2">点歌人 · {{ userStore.resolveName(player.nowPlaying.enqueuedById, player.nowPlaying.enqueuedByName) }}</span>
          </div>
        </div>

        <!-- 歌词：固定紧凑高度，仅显示上句 / 当前句 / 下句并居中对齐，采用与横屏沉浸一致的 Bloom 滚动（无模糊） -->
        <div v-if="parsedLyrics.length" data-portrait-lyric-box class="mx-auto w-full max-w-[min(20rem,calc(100%-1.5rem))] border border-medical-200 bg-surface-1/85 px-3 py-2.5">
          <div class="mb-1.5 flex items-center justify-between font-mono text-[9px] tracking-[0.16em] text-medical-500">
            <span>LYRICS</span><span>SYNC</span>
          </div>
          <div class="h-[clamp(5rem,14vh,7.5rem)] w-full">
            <BedsideLyrics
                variant="portrait"
                :lines="parsedLyrics"
                :active-index="currentLineIndex"
                :track-key="player.nowPlaying?.music?.id || ''"
                :get-progress="getLyricProgressMs"
                :progress-ms="playbackTimeMs"
                :is-paused="player.isPaused"
            />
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

        <!-- 竖屏音量调整：与歌词框同宽对齐，竖屏正常与竖屏沉浸均可用 -->
        <PlayerControl
            variant="portrait-volume"
            class="mx-auto w-full max-w-[min(20rem,calc(100%-1.5rem))]"
        />
        <button v-if="!wallpaper.active && player.queue.length" type="button" class="mx-auto flex min-h-11 w-full max-w-[min(20rem,calc(100%-1.5rem))] items-center gap-2 border-y border-medical-200 text-left text-xs text-medical-800 active:bg-medical-100" @click="uiStore.mobileQueueOpen = true" :aria-label="`查看播放队列，共 ${player.queue.length} 首，${upcomingLabel} ${upcomingTitle}`">
          <ListMusic class="h-4 w-4 shrink-0 text-accent-text" />
          <span class="shrink-0 text-medical-600">{{ upcomingLabel }}</span>
          <span :key="upcomingTitle" class="mp-track-label flex-1 truncate font-bold">{{ upcomingTitle }}</span>
          <span class="font-mono tabular-nums text-accent-text">{{ player.queue.length }}</span>
          <ChevronRight class="h-4 w-4 shrink-0" />
        </button>
      </div>
      </div>
    </div>

    <!-- 桌面端：保留原有的舞台式绝对定位布局 -->
    <div v-else class="studio-stage relative flex h-full w-full items-center justify-center overflow-hidden" :class="{ 'studio-compact': height < 460 }">

    <!-- LAYER 0: 静态背景层 (最底层) -->
    <div class="absolute inset-0 z-0 pointer-events-none">
      <!-- 16 颗宽柔点光源：连续游走，各自响应一段连续频带 -->
      <canvas ref="lightsRef" aria-hidden="true" class="absolute inset-0 w-full h-full"></canvas>
      <div class="studio-field absolute inset-0"></div>
      <!-- 频谱字标：取时频谱之思想（频率→位置、能量→强度、时间→余辉），落在本站字标上 -->
      <div aria-hidden="true" class="absolute inset-0 flex items-center justify-center select-none">
        <div ref="wordRef" class="spectral-word text-[12vw] font-bold tracking-tighter whitespace-nowrap blur-[3px]">
          <span v-for="(ch, i) in wordLetters" :key="i" class="spectral-letter">{{ ch === ' ' ? ' ' : ch }}</span>
        </div>
      </div>
      <div class="stage-bounds absolute inset-10">
        <i v-for="n in 4" :key="n" class="mp-cross"></i>
      </div>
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
      <!-- 桌面同时钉住上下沿：只让歌词区自己缩，LYRIC_SYSTEM 标题不会被内容顶出视口 -->
      <div class="console-lyrics absolute font-mono transition-all duration-300">
        <div class="console-lyrics-head text-[10px] text-accent-text mb-1 tracking-widest border-b border-accent/30 pb-1">
          {{ parsedLyrics.length ? 'LYRIC_SYSTEM' : (player.nowPlaying ? 'TRACK_DATA · NO LYRIC' : 'TRACK_DATA') }}
        </div>
        <div class="console-lyrics-body space-y-1 text-xs font-normal leading-tight flex flex-col justify-end">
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
          <!-- 桌面由这层撑满剩余高度并允许收缩；LyricStage 是多根组件，class 不会自动继承 -->
          <div v-else class="w-full md:min-h-0 md:flex-1 md:flex md:flex-col">
            <LyricStage
                :lines="parsedLyrics"
                :active-index="currentLineIndex"
                :track-key="player.nowPlaying?.music?.id || ''"
                :max-history="20"
                :get-progress="getLyricProgressMs"
                :progress-ms="playbackTimeMs"
                :is-paused="player.isPaused"
                viewport-class="max-h-[34rem]"
            />
          </div>
        </div>
      </div>


    </div>

    <!-- LAYER 2.5: live chat danmaku. It is visual-only and never blocks playback controls. -->
    <div aria-hidden="true" class="absolute inset-0 z-20 overflow-hidden pointer-events-none">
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
        <div aria-hidden="true" class="cover-guides">
          <i v-for="n in 4" :key="n" class="mp-cross"></i>
        </div>
        <div
            v-if="player.nowPlaying?.enqueuedById"
            class="desktop-req-by absolute bottom-full right-0 z-20 mb-1.5 flex max-w-full items-center gap-2 font-mono text-[10px] text-accent-text select-none"
            :title="userStore.resolveName(player.nowPlaying.enqueuedById, player.nowPlaying.enqueuedByName)"
        >
          <span class="shrink-0 whitespace-nowrap leading-tight">REQ_BY</span>
          <BedsideMarquee
              tag="span"
              fit-content
              :text="userStore.resolveName(player.nowPlaying.enqueuedById, player.nowPlaying.enqueuedByName)"
              text-class="font-bold text-medical-600 border-b border-medical-300 leading-tight"
              class="desktop-req-by-marquee"
          />
        </div>

        <StudioCover
            ref="coverBoxRef"
            :cover-class="height < 460 ? 'compact-art' : undefined"
            :is-hovering="isHovering"
            :is-bursting="isBursting"
            :has-liked="hasLiked"
            :allow-hover="!isMobile"
            @hover-change="v => (isHovering = v)"
            @like="handleCoverClick"
        />
      </div>
    </div>
    </div>
    <!-- 右侧：音频遥测（真实测量；B1 三频段电平 + B4 带时间戳的滚动日志）；横屏沉浸态附带磨砂背板并位于歌词之上 -->
    <div
        v-if="wallpaper.active || !isMobile"
        :class="isBedside
            ? 'bedside-bottom-right-dock pointer-events-none absolute bottom-[max(0.75rem,var(--inset-bottom))] right-[max(0.75rem,var(--inset-right))] z-30 flex items-end gap-2.5'
            : 'contents'"
    >
      <div
          ref="telemetryCardRef"
          class="console-telemetry select-none font-mono text-[10px] text-medical-500 pointer-events-none"
          :class="isBedside
              ? 'bedside-telemetry relative w-[min(196px,32vw)]'
              : 'absolute bottom-8 right-16 xl:right-8 z-20 w-[220px] xl:w-[240px]'"
          :style="isBedside && bedsideTelemetryScale < 0.995
              ? { transform: `scale(${bedsideTelemetryScale.toFixed(4)})`, transformOrigin: 'bottom right' }
              : undefined"
          role="group"
          aria-label="音量计"
      >
        <div
            class="absolute inset-0 chamfer-tl"
            :class="isBedside
                ? 'bedside-telemetry-glass bg-surface-1/78 backdrop-blur-md border border-medical-200/75 shadow-lg'
                : 'bg-medical-50/72'"
        ></div>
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

      <!-- 仅在需要时出现：移动端 + Bedside 沉浸态 + 浏览器支持全屏 + 当前未全屏 + 非独立 PWA（桌面端按 F11） -->
      <button
          v-if="showFullscreenButton"
          type="button"
          data-bedside-interactive
          @click="enterFullscreen"
          class="bedside-fullscreen-btn pointer-events-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-medical-200/80 bg-surface-1/80 text-medical-700 shadow-lg backdrop-blur-md transition-colors hover:border-accent hover:text-accent-text active:scale-95"
          aria-label="进入全屏"
          title="进入全屏"
      >
        <Maximize2 class="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, computed, watch, nextTick } from 'vue';
import { usePlayerStore } from '../stores/player';
import { useUserStore } from '../stores/user';
import { useWallpaperStore } from '../stores/wallpaper.js';
import { useEventListener } from '@vueuse/core';
import { parseStructuredLyrics, buildDisplayLyrics } from '../utils/parser';
import { findActiveLyricIndex } from '../logic/lyricBloom.js';
import { useLyricSettingsStore } from '../stores/lyricSettings';
import { AudioVisualizer } from '../logic/AudioVisualizer';
import { SpectralWordmark } from '../logic/SpectralWordmark.js';
import { globalGate } from '../logic/Glitch.js';
import { fidelity } from '../logic/Fidelity.js';
import { AudioTelemetry } from '../logic/AudioTelemetry.js';
import { PointLights } from '../logic/PointLights.js';
import { useUiStore } from '../stores/ui';
import BedsideLyrics from './BedsideLyrics.vue';
import BedsideMarquee from './BedsideMarquee.vue';
import StudioCover from './StudioCover.vue';
import TrackArtwork from './TrackArtwork.vue';
import LikeBurst from './LikeBurst.vue';
import PlayerControl from './PlayerControl.vue';
import LyricStage from './LyricStage.vue';
import SignalLight from './SignalLight.vue';
import SignalRail from './SignalRail.vue';
import { useBedsideMode } from '../composables/useBedsideMode.js';
import { computeBedsideRingLayout } from '../logic/bedsideMode.js';
import { formatDuration, PLATFORM_LABEL } from '../logic/searchMerge.js';
import { ChevronRight, ListMusic, Maximize2, VolumeX, Zap } from 'lucide-vue-next';

defineEmits(['search', 'resume-audio']);

const userStore = useUserStore();
const player = usePlayerStore();
const wallpaper = useWallpaperStore();
const uiStore = useUiStore();
const lyricSettings = useLyricSettingsStore();
const { width, height, isBedside, isPortraitWallpaper, showFullscreenButton, enterFullscreen } = useBedsideMode();
const canvasRef = ref(null);
const wordRef = ref(null);
const lightsRef = ref(null);
const telemetryRef = ref(null);
const telemetryCardRef = ref(null);
const srRef = ref(null);
const bedsideStageRef = ref(null);
const bedsideLyricPaneRef = ref(null);
const bedsideTelemetryScale = ref(1);
const bedsideArcRadius = ref(540);
const bedsideMaxArcShift = ref(44);
const bedsideCanvasStyle = ref({});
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
const resolveCoverEl = () => coverBoxRef.value?.el || coverBoxRef.value || null;
const currentCover = computed(() => player.nowPlaying?.music.coverUrl);
const isMobile = computed(() => width.value < 768);
// 竖屏/移动端纵向布局：普通模式下宽度 < 768px，或沉浸模式下宽高比 < 0.8
const isPortraitLayout = computed(() => isPortraitWallpaper.value || isMobile.value);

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
    { k: 'LENGTH', v: music.duration > 0 ? formatDuration(music.duration) : '—' },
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

const coverProgress = computed(() => {
  const duration = player.nowPlaying?.music.duration;
  return duration > 0 ? Math.min(100, Math.max(0, player.localProgress / duration * 100)) : 0;
});
const nextReady = computed(() => {
  const ready = item => !item.status || item.status === 'READY';
  return player.queue.find(item => item.priority === 'GLOBAL_TOP' && ready(item)) || player.queue.find(ready);
});
const upcomingLabel = computed(() => player.isShuffle || player.isRepeatOne || !nextReady.value ? '播放队列' : '下一首');
const upcomingTitle = computed(() => {
  if (player.isShuffle) return '随机播放';
  if (player.isRepeatOne) return '单曲循环';
  return nextReady.value?.music.name || '查看歌曲状态';
});

const mobileFacts = computed(() => trackFacts.value.filter((fact) => fact.k !== 'REQUEST'));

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
const baseLyrics = computed(() => parseStructuredLyrics({
  lrc: player.lyricText,
  tlyric: player.lyricTranslation,
  yrc: player.lyricYrc,
  ytlrc: player.lyricYtlrc,
  ttml: player.lyricTtml
}));
const parsedLyrics = computed(() => buildDisplayLyrics(baseLyrics.value, {
  showTranslation: lyricSettings.showTranslation,
  wordSynced: lyricSettings.wordSynced
}));
const currentLineIndex = ref(-1);
const playbackTimeMs = ref(0);
const getLyricProgressMs = () => player.getCurrentProgress() + lyricSettings.timeOffsetMs;


const syncActiveLyricLine = () => {
  if (player.nowPlaying && parsedLyrics.value.length > 0) {
    const currentTime = getLyricProgressMs();
    playbackTimeMs.value = currentTime;
    const activeIdx = findActiveLyricIndex(parsedLyrics.value, currentTime);
    if (activeIdx !== currentLineIndex.value) currentLineIndex.value = activeIdx;
  } else {
    playbackTimeMs.value = 0;
    currentLineIndex.value = -1;
  }
};

watch([parsedLyrics, () => lyricSettings.timeOffsetMs], () => {
  currentLineIndex.value = -1;
  syncActiveLyricLine();
}, { immediate: true });

// === 系统日志逻辑 (Realtime) ===
let updateInterval;

const visualizer = new AudioVisualizer();
let resizeObserver = null;
const isVisualizerActive = computed(() => !!player.nowPlaying && !player.isPaused);

const updateBedsideTelemetryScale = (stageHeight) => {
  if (!isBedside.value) {
    bedsideTelemetryScale.value = 1;
    return;
  }
  const card = telemetryCardRef.value;
  const vh = stageHeight || height.value || 0;
  if (!card || !(vh > 0)) {
    bedsideTelemetryScale.value = 1;
    return;
  }
  const naturalHeight = card.offsetHeight || 112;
  const maxAllowed = Math.max(68, vh / 3);
  bedsideTelemetryScale.value = naturalHeight > maxAllowed ? maxAllowed / naturalHeight : 1;
};

// 画布 CSS 尺寸变化（断点/旋屏/侧栏收合）时重设内部分辨率与环场几何。
// 画布恒为「容器内最大正方形」（封顶 1000px），由 JS 定尺寸而非 CSS aspect-ratio，
// 免短容器把方格压成矩形（矩形画布会把圆环画成椭圆）。
const refreshVisualizerMetrics = () => {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const coverEl = resolveCoverEl();

  if (isBedside.value) {
    const stage = bedsideStageRef.value || canvas.parentElement;
    if (!stage) return;
    const stageRect = stage.getBoundingClientRect();
    const vw = stageRect.width || width.value;
    const vh = stageRect.height || height.value;
    const coverRect = coverEl?.getBoundingClientRect?.();
    const lyricRect = bedsideLyricPaneRef.value?.getBoundingClientRect?.();
    const coverSize = coverRect?.width || Math.min(vh * 0.58, vw * 0.3);
    const coverRight = coverRect ? (coverRect.right - stageRect.left) : vw * 0.37;
    const lyricLeft = lyricRect ? (lyricRect.left - stageRect.left) : vw * 0.53;

    const plan = computeBedsideRingLayout({
      viewportWidth: vw,
      viewportHeight: vh,
      coverRight,
      coverSize,
      lyricLeft
    });

    bedsideArcRadius.value = plan.outerRadius;
    bedsideMaxArcShift.value = Math.round(Math.min(48, Math.max(20, (vw - lyricLeft) * 0.11)));
    bedsideCanvasStyle.value = {
      left: `${plan.centerX.toFixed(1)}px`,
      top: `${plan.centerY.toFixed(1)}px`,
      width: `${plan.canvasSize}px`,
      height: `${plan.canvasSize}px`
    };
    canvas.style.width = `${plan.canvasSize}px`;
    canvas.style.height = `${plan.canvasSize}px`;
    visualizer.fitResolution(2048);
    visualizer.layoutCustomRings(plan.radiiCss);
    updateBedsideTelemetryScale(vh);
    return;
  }

  bedsideTelemetryScale.value = 1;
  bedsideCanvasStyle.value = {};
  const host = canvas.parentElement;
  if (host) {
    const size = Math.max(200, Math.min(host.clientWidth, host.clientHeight, 1000));
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
  }
  visualizer.fitResolution();
  visualizer.layoutRings(coverEl?.offsetWidth || 0);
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
// The cover is observed alongside the canvas because its size responds to
// viewport and Bedside layout changes, and layoutRings() derives the ring
// geometry from the cover's width. Watching only the canvas could leave ring
// geometry out of sync with the cover after a resize or mode transition.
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
  const coverEl = resolveCoverEl();
  if (coverEl) resizeObserver.observe(coverEl);
}, { flush: 'post' });

// The cover node is recreated when the layout switches between mobile, bedside and
// desktop, so the observer has to be re-pointed at the new element.
watch(coverBoxRef, () => {
  const coverEl = resolveCoverEl();
  if (!coverEl || !resizeObserver) return;
  resizeObserver.observe(coverEl);
  refreshVisualizerMetrics();
}, { flush: 'post' });

watch([isBedside, width, height, telemetryCardRef], () => {
  refreshVisualizerMetrics();
  updateBedsideTelemetryScale();
}, { flush: 'post' });

watch(lightsRef, (canvas) => {
  lights.unmount();
  if (canvas) lights.mount(canvas);
}, { flush: 'post' });

watch(wordRef, (root) => {
  if (!root) wordmark.unmount();
  else wordmark.attach(root);
}, { flush: 'post' });

watch([telemetryRef, srRef], ([root, summary]) => {
  telemetry.attach(root, summary);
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
    // 歌词进度更新（暂停状态下拖动进度条也能同步更新）
    if (player.nowPlaying && parsedLyrics.value.length > 0) {
      syncActiveLyricLine();
    }
    // 音频遥测：内部节流到 12.5Hz；无频谱时电平自然回落
    telemetry.setState({ connected: player.connected, queue: player.queue.length });
    fidelity.setState({ connected: player.connected, buffering: !!player.isBuffering }).update();
    telemetry.tick();
  }, 50);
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
.bedside-stage {
  --bedside-cover: clamp(150px, min(58dvh, 30vw), 500px);
  --bedside-left-inset: max(var(--inset-left), 6vw);
  --bedside-lyric-left: max(51%, calc(var(--bedside-left-inset) + var(--bedside-cover) + 12vw));
}
.bedside-left-col {
  left: var(--bedside-left-inset);
  width: var(--bedside-cover);
}
.bedside-lyric-pane {
  left: var(--bedside-lyric-left);
}
.bedside-telemetry {
  font-size: 8.5px;
  line-height: 1.15;
}
.bedside-telemetry > .relative {
  gap: 2px;
  padding: 4px 6px;
}
.bedside-telemetry [data-band] > span:nth-child(2) {
  height: 4px;
}
.bedside-telemetry .telem-value {
  font-size: 9px;
}
.bedside-telemetry [data-line] {
  font-size: 7.5px;
  line-height: 1.15;
}
.bedside-telemetry [data-meta="link"] {
  font-size: 8px;
}
@media (min-width: 1024px) and (min-height: 640px) {
  .bedside-telemetry {
    width: 224px;
    font-size: 9.5px;
    line-height: 1.2;
  }
  .bedside-telemetry > .relative {
    gap: 3px;
    padding: 6px 8px;
  }
  .bedside-telemetry [data-band] > span:nth-child(2) {
    height: 5px;
  }
  .bedside-telemetry .telem-value {
    font-size: 10px;
  }
  .bedside-telemetry [data-line] {
    font-size: 8.5px;
  }
  .bedside-telemetry [data-meta="link"] {
    font-size: 8.5px;
  }
}
.wallpaper-console-compact { display: grid; grid-template-rows: minmax(0, 1fr) auto; }
.wallpaper-console-compact .console-telemetry {
  position: relative;
  inset: auto;
  width: min(20rem, calc(100% - 1.5rem));
  margin: 0 auto .75rem;
}
.studio-compact :deep(.compact-art) {
  width: clamp(88px, calc(100dvh - 228px - var(--inset-top) - var(--inset-bottom)), 196px);
  aspect-ratio: 1;
}
.studio-compact .stage-bounds { inset-block: 20px; }
.studio-stage .cover-guides::before { inset-inline: -24px; }
.studio-stage .cover-guides::after { inset-block: -32px; }
.studio-stage .desktop-req-by { margin-bottom: 15px; }
.studio-field, .portrait-deck .cover-guides::before {
  --grid: rgb(var(--medical-500) / .085);
  background-image: linear-gradient(var(--grid) 1px, transparent 1px), linear-gradient(90deg,var(--grid) 1px, transparent 1px);
  background-size: 40px 40px;
  background-position: calc(50% + 20px) calc(50% + 20px);
}
.stage-bounds, .cover-guides {
  --guide: rgb(var(--medical-500) / .31);
  box-shadow: inset 0 0 0 1px var(--guide);
  pointer-events: none;
}
.cover-guides {
  position: absolute;
  inset: -10px;
  color: rgb(var(--accent-text));
}
.cover-guides::before, .cover-guides::after {
  content: '';
  position: absolute;
  inset: 0 -50vw;
  border-block: 1px dashed var(--guide);
}
.cover-guides::after { inset: -32px 0; border: 0; border-inline: 1px dashed var(--guide); }
.mp-cross { position: absolute; width: 13px; height: 13px; transform: translate(-50%,-50%); background: linear-gradient(currentColor,currentColor) center/100% 1px no-repeat,linear-gradient(currentColor,currentColor) center/1px 100% no-repeat; }
.mp-cross:nth-child(even) { left: 100%; }
.mp-cross:nth-child(3), .mp-cross:nth-child(4) { top: 100%; }
.portrait-deck {
  --rail: min(20rem, calc(100% - 1.5rem));
  padding-block: 50px 14px;
  position: relative;
  overflow: clip;
}
.portrait-deck .cover-guides { bottom: auto; aspect-ratio: 1; }
.portrait-deck .cover-guides::after { inset: -80px 0 -36px; }
.portrait-like { position:absolute; top:100%; right:calc(-1 * min(18vw, 76px)); margin:0; padding:0; transform:translateY(-100%); }
.portrait-like button {
  min-width:44px;
  width:auto;
  padding-inline:5px;
  border-radius:0;
  clip-path:polygon(0 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%);
}
.portrait-like button:focus-visible { outline-offset:-3px; }
.portrait-deck .portrait-title { width:var(--rail); margin-inline:auto; text-align:left; }
.portrait-deck > button { background:rgb(var(--surface-1) / .8); padding-inline:10px; }
.portrait-deck .portrait-title h2 { font-size:clamp(18px,5.6vw,24px); text-wrap:balance; }
.portrait-deck .portrait-title > div { justify-content:flex-start; }
.portrait-deck [data-portrait-lyric-box] { position:relative; }
.portrait-deck [data-portrait-lyric-box] :deep(.bedside-lyric-primary) { font-size:14px; }
.portrait-deck [data-portrait-lyric-box] :deep(.bedside-lyric-secondary) { font-size:11px; }
.portrait-deck [data-portrait-lyric-box]::before, .portrait-deck [data-portrait-lyric-box]::after {
  content:''; position:absolute; top:50%; width:7px; height:2px; background:rgb(var(--accent)); left:-4px;
}
.portrait-deck [data-portrait-lyric-box]::after { left:auto; right:-4px; }
.portrait-deck .mobile-cover { margin-bottom:39px; }
.cover-dial { width: 144%; left: -22%; top: 0; transform: translateY(-15.278%); }
.dial-progress { transition: stroke-dashoffset 250ms linear; }
.portrait-deck [data-portrait-lyric-box] { border-top: 2px solid rgb(var(--accent)); }
@media (max-height: 760px) {
  .portrait-deck { gap: 6px; padding-block: 39px 8px; }
  .portrait-deck .mobile-cover { max-width: min(48vw, 21dvh); margin-bottom: 34px; }
}
.wallpaper-console-compact .mobile-cover {
  max-width: min(72vw, 43dvh, 20rem);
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

/*
 * 歌词栏几何：手机贴底固定高度；桌面同时钉住上沿，只有歌词区可以被压缩。
 * 写在组件 scoped CSS 里，不依赖 Tailwind 的媒体查询排序。
 */
.console-lyrics {
  left: 0;
  right: 0;
  bottom: 1.75rem;
  height: 16rem;
  padding-bottom: .5rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
}
.console-lyrics > .console-lyrics-head { display: none; }
.console-lyrics > .console-lyrics-body { min-height: 0; width: 100%; }

@media (min-width: 768px) {
  /*
   * 桌面：仍以底边为锚，高度跟随歌词内容往上长；只在天花板处封顶，
   * 封顶后由下方歌词区自己收缩，标题始终贴在盒子上沿、不会被顶出视口。
   */
  .console-lyrics {
    left: 2.5rem;
    right: auto;
    top: auto;
    bottom: 2.5rem;
    height: auto;
    max-height: calc(100% - 5rem);
    /* 封面宽度是 min(60vw, 14rem)，这里按它的实际占位让开，避免压到封面 */
    width: min(19rem, calc(50% - min(30vw, 7rem) - 4rem));
    padding-inline: .65rem .75rem;
    align-items: flex-start;
    justify-content: flex-start;
  }
  .console-lyrics > .console-lyrics-head { display: block; flex-shrink: 0; }
  /* 视口自己也跟随内容；这里只给天花板，别用 h-full（父层是 auto 会算成 0） */
  .console-lyrics .lyric-stage-viewport { max-height: calc(100dvh - 12rem); font-size: 11px; }
  .console-lyrics-head { font-size: 9px; }
  .console-lyrics > .console-lyrics-body {
    flex: 0 1 auto;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
  }
}
</style>
