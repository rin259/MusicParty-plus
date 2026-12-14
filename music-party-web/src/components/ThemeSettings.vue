<template>
  <dialog ref="dialog" aria-labelledby="theme-settings-title" class="theme-dialog border border-medical-200 bg-surface-1 text-medical-900 shadow-2xl" @cancel.prevent="appearance.cancel" @click="onBackdrop">
    <div class="flex max-h-[inherit] min-h-0 flex-col">
      <header class="flex shrink-0 items-center justify-between gap-3 border-b border-medical-200 px-4 py-3 md:px-5">
        <div class="min-w-0">
          <h2 id="theme-settings-title" class="m-0 text-lg font-bold">外观与主题</h2>
        </div>
        <button type="button" autofocus class="flex h-11 w-11 shrink-0 items-center justify-center text-medical-600 hover:bg-medical-100" aria-label="关闭主题设置" @click="appearance.cancel"><X class="h-5 w-5" /></button>
      </header>

      <div class="min-h-0 space-y-6 overflow-y-auto overscroll-contain p-4 md:p-5">
        <p v-if="notice" role="status" class="border border-medical-200 bg-medical-50 p-3 text-xs text-medical-600">{{ notice }}</p>
        <fieldset class="min-w-0">
          <legend class="mb-2 text-sm font-bold">显示模式</legend>
          <div class="grid grid-cols-3 gap-2">
            <button v-for="item in modes" :key="item.value" type="button" :aria-pressed="draft.mode === item.value" class="flex min-h-11 items-center justify-center gap-1.5 border px-2 text-xs font-bold" :class="selected(draft.mode === item.value)" @click="draft.mode = item.value; preview()"><component :is="item.icon" class="h-4 w-4 shrink-0" />{{ item.label }}</button>
          </div>
        </fieldset>
        <fieldset class="min-w-0">
          <legend class="mb-2 text-sm font-bold">主题样式</legend>
          <div class="grid grid-cols-2 gap-2">
            <button v-for="item in appearances" :key="item.id" type="button" :aria-pressed="draft.appearance === item.id" class="flex min-h-11 items-center justify-center border px-2 text-xs font-bold" :class="selected(draft.appearance === item.id)" @click="draft.appearance = item.id; preview()">{{ item.label }}</button>
          </div>
        </fieldset>

        <section class="border-t border-medical-200 pt-4">
          <div class="flex items-center justify-between gap-3">
            <label for="glass-transparency" class="text-sm font-bold">玻璃透明度</label>
            <output for="glass-transparency" class="font-mono text-sm tabular-nums text-accent-text">{{ draft.glassTransparency }}%</output>
          </div>
          <input id="glass-transparency" v-model.number="draft.glassTransparency" type="range" min="0" max="60" step="1"
                 class="mp-range block w-full" :aria-valuetext="`${draft.glassTransparency}%`" aria-describedby="glass-hint"
                 @input="previewGlass" @change="preview" />
          <p id="glass-hint" class="m-0 text-xs text-medical-600">数值越高，玻璃下的背景越清晰。文字和图标保持实色。</p>
        </section>

        <section aria-labelledby="typography-settings-title" class="border-t border-medical-200 pt-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 id="typography-settings-title" class="text-sm font-bold">字体</h3>
            <div class="flex flex-wrap items-center gap-1.5">
              <button
                  v-if="localFontsSupported"
                  type="button"
                  :disabled="loadingLocalFonts" :aria-busy="loadingLocalFonts"
                  class="min-h-9 border border-medical-200 bg-medical-50 px-2.5 text-xs font-bold text-medical-700 hover:border-accent hover:text-accent-text disabled:opacity-50"
                  @click="loadLocalFonts"
              >
                {{ loadingLocalFonts ? '读取中…' : (installedFonts.length ? `已读取 ${installedFonts.length} 款本机字体` : '读取本机字体') }}
              </button>
              <label
                  class="inline-flex min-h-9 cursor-pointer items-center border border-medical-200 bg-medical-50 px-2.5 text-xs font-bold text-medical-700 hover:border-accent hover:text-accent-text"
                  :aria-busy="importingFontFile" :class="{ 'pointer-events-none opacity-50': importingFontFile }"
              >
                {{ importingFontFile ? '导入中…' : '导入字体文件' }}
                <input
                    type="file"
                    accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2,application/x-font-ttf,application/font-woff,application/octet-stream"
                    class="sr-only"
                    aria-label="导入字体文件"
                    :disabled="importingFontFile"
                    @change="onImportFontFile"
                />
              </label>
            </div>
          </div>
          <p class="mt-1.5 text-xs leading-relaxed text-medical-600">支持读取本机列表、导入字体文件（.ttf/.otf/.woff/.woff2，仅存本机浏览器）或直接输入字体名；输入时仅自动匹配本地字体，点击「搜索匹配」再按「本地字体 › fonts.loli.net › ZeoSeven」查询在线索引。界面、等宽（遥测与时间码）与歌词字体可独立设置。</p>
          <p v-if="localFontNotice" class="mt-2 border border-medical-200 bg-medical-50 px-2.5 py-2 text-xs text-medical-600">{{ localFontNotice }}</p>
          <p v-if="uploadFontNotice" class="mt-2 border border-medical-200 bg-medical-50 px-2.5 py-2 text-xs text-medical-600">{{ uploadFontNotice }}</p>

          <div v-if="uploadedFonts.length" class="mt-3 border border-medical-200 bg-medical-50 p-3">
            <div class="mb-2 flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-medical-800">已导入字体文件 ({{ uploadedFonts.length }})</span>
            </div>
            <div class="space-y-1.5">
              <div
                  v-for="item in uploadedFonts"
                  :key="item.id"
                  class="flex flex-wrap items-center justify-between gap-2 border border-medical-200 bg-surface-1 px-2.5 py-1.5"
              >
                <div class="min-w-0 flex-1">
                  <p class="truncate text-xs font-bold text-medical-800" :style="{ fontFamily: JSON.stringify(item.cssFamily) }">{{ item.name }}</p>
                  <p class="truncate text-[10px] text-medical-500">{{ item.fileName }} · {{ formatFontFileSize(item.size) }}</p>
                </div>
                <div class="flex shrink-0 flex-wrap items-center gap-1">
                  <button
                      type="button"
                      class="min-h-8 border px-2 text-[11px] font-bold"
                      :class="selected(isUploadActive('sans', item.id))"
                      @click="applyUploadedFont('sans', item)"
                  >界面</button>
                  <button
                      type="button"
                      class="min-h-8 border px-2 text-[11px] font-bold"
                      :class="selected(isUploadActive('mono', item.id))"
                      @click="applyUploadedFont('mono', item)"
                  >等宽</button>
                  <button
                      type="button"
                      class="min-h-8 border px-2 text-[11px] font-bold"
                      :class="selected(isUploadActive('lyric', item.id))"
                      @click="applyUploadedFont('lyric', item)"
                  >歌词</button>
                  <button
                      type="button"
                      class="min-h-8 border border-medical-200 bg-medical-50 px-2 text-[11px] font-bold text-medical-600 hover:border-danger hover:text-danger"
                      @click="removeUploadedFont(item.id)"
                  >删除</button>
                </div>
              </div>
            </div>
          </div>

          <div class="mt-3 space-y-4">
            <div v-for="slot in fontSlots" :key="slot.key" class="min-w-0 border border-medical-200 bg-medical-50 p-3">
              <div class="flex items-center justify-between gap-2">
                <label :for="`font-input-${slot.key}`" class="text-xs font-bold text-medical-800">{{ slot.label }}</label>
                <button
                    type="button"
                    class="text-xs font-bold text-medical-500 hover:text-accent-text disabled:opacity-40"
                    :disabled="!draft.fonts[slot.key]"
                    @click="resetFontSlot(slot.key)"
                >恢复默认</button>
              </div>
              <div class="mt-2 flex min-w-0 items-center gap-1.5">
                <input
                    :id="`font-input-${slot.key}`"
                    v-model="draft.fonts[slot.key]"
                    type="text"
                    maxlength="80"
                    spellcheck="false"
                    :placeholder="slot.placeholder"
                    class="h-10 w-full min-w-0 flex-1 border border-medical-200 bg-surface-1 px-2.5 text-xs text-medical-900 outline-none focus:border-accent"
                    @input="onFontInput(slot.key)"
                />
                <button
                    type="button"
                    class="h-10 shrink-0 border border-medical-200 bg-surface-1 px-2.5 text-xs font-bold text-medical-700 hover:border-accent hover:text-accent-text disabled:opacity-40"
                    :aria-busy="fontSlotStatus[slot.key].loading" :disabled="!draft.fonts[slot.key]?.trim() || fontSlotStatus[slot.key].loading"
                    @click="resolveFontSlot(slot.key)"
                >{{ fontSlotStatus[slot.key].loading ? '匹配中…' : '搜索匹配' }}</button>
                <button
                    v-if="installedFonts.length"
                    type="button"
                    class="h-10 shrink-0 border px-2.5 text-xs font-bold"
                    :class="selected(activeFontPicker === slot.key)"
                    @click="toggleFontPicker(slot.key)"
                >{{ activeFontPicker === slot.key ? '收起列表' : '本机列表' }}</button>
              </div>
              <p
                  v-if="fontSlotStatus[slot.key].text"
                  class="mt-1.5 text-[11px] leading-relaxed"
                  :class="fontSlotStatus[slot.key].tone === 'error' ? 'text-danger' : fontSlotStatus[slot.key].tone === 'ok' ? 'text-accent-text' : 'text-medical-500'"
              >{{ fontSlotStatus[slot.key].text }}</p>
              <div v-if="installedFonts.length && activeFontPicker === slot.key" class="mt-2.5 border border-medical-200 bg-surface-1 p-2">
                <input
                    v-model="fontSearch"
                    type="search"
                    placeholder="筛选本机字体名…"
                    aria-label="筛选本机字体名"
                    class="h-9 w-full border border-medical-200 bg-medical-50 px-2.5 text-xs text-medical-900 outline-none focus:border-accent"
                />
                <div class="mt-2 max-h-40 space-y-1 overflow-y-auto pr-1">
                  <button
                      v-for="family in filteredInstalledFonts"
                      :key="family"
                      type="button"
                      class="flex min-h-9 w-full items-center justify-between gap-2 border px-2.5 py-1.5 text-left text-xs"
                      :class="selected(draft.fonts[slot.key] === family && !draft.fonts.sources?.[slot.key])"
                      @click="selectInstalledFont(slot.key, family)"
                  >
                    <span class="truncate" :style="{ fontFamily: JSON.stringify(family) }">{{ family }}</span>
                    <span class="shrink-0 font-mono text-[10px] text-medical-500" :style="{ fontFamily: JSON.stringify(family) }">Aa 永</span>
                  </button>
                  <p v-if="!filteredInstalledFonts.length" class="py-3 text-center text-xs text-medical-500">没有匹配的本机字体</p>
                </div>
              </div>
              <div v-if="slot.key === 'lyric'" class="mt-2.5 space-y-2 border-t border-medical-200/80 pt-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span class="text-xs font-medium text-medical-700">歌词时间调整</span>
                    <span class="ml-1.5 text-[11px] text-medical-500">正值提前 · 负值延后</span>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <button
                        type="button"
                        aria-label="歌词延后 0.5 秒"
                        class="min-h-8 border border-medical-200 bg-surface-1 px-2 text-xs font-bold text-medical-700 hover:border-accent hover:text-accent-text"
                        @click="adjustLyricTimeOffset(-LYRIC_TIME_OFFSET_STEP_MS)"
                    >-0.5s</button>
                    <span
                        data-lyric-offset-value
                        class="min-w-[4.5rem] text-center font-mono text-xs font-bold tabular-nums text-medical-900"
                    >{{ formatLyricTimeOffset(lyricDraft.timeOffsetMs) }}</span>
                    <button
                        type="button"
                        aria-label="歌词提前 0.5 秒"
                        class="min-h-8 border border-medical-200 bg-surface-1 px-2 text-xs font-bold text-medical-700 hover:border-accent hover:text-accent-text"
                        @click="adjustLyricTimeOffset(LYRIC_TIME_OFFSET_STEP_MS)"
                    >+0.5s</button>
                    <button
                        type="button"
                        class="min-h-8 border border-medical-200 bg-surface-1 px-2 text-xs font-medium text-medical-600 hover:border-accent hover:text-accent-text disabled:cursor-not-allowed disabled:opacity-45"
                        :disabled="lyricDraft.timeOffsetMs === 0"
                        @click="resetLyricTimeOffset"
                    >还原</button>
                  </div>
                </div>
                <div class="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
                  <label class="inline-flex min-h-9 cursor-pointer select-none items-center gap-2 text-xs font-medium text-medical-700">
                    <input
                        v-model="lyricDraft.wordSynced"
                        type="checkbox"
                        class="h-4 w-4 accent-[rgb(var(--accent))]"
                        @change="previewLyricSettings"
                    />
                    逐字歌词
                  </label>
                  <label class="inline-flex min-h-9 cursor-pointer select-none items-center gap-2 text-xs font-medium text-medical-700">
                    <input
                        v-model="lyricDraft.showTranslation"
                        type="checkbox"
                        class="h-4 w-4 accent-[rgb(var(--accent))]"
                        @change="previewLyricSettings"
                    />
                    显示歌词翻译
                  </label>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="wallpaper-settings-title" class="border-t border-medical-200 pt-5">
          <h3 id="wallpaper-settings-title" class="text-sm font-bold">壁纸模式</h3>
          <p class="mt-1.5 text-xs leading-relaxed text-medical-600">靠近边缘展开边栏：死区为边缘防误触范围，越过死区进入反应距离即触发。</p>
          <fieldset v-for="metric in wallpaperMetrics" :key="metric.key" class="mt-4 min-w-0 border border-medical-200 bg-medical-50 px-3 pb-3">
            <legend class="px-1 text-xs font-bold">{{ metric.label }}</legend>
            <label class="mb-2 flex min-h-9 w-fit cursor-pointer items-center gap-2 text-xs font-medium text-medical-700">
              <input v-model="wallpaperDraft[metric.key].linked" type="checkbox" class="h-4 w-4 accent-[rgb(var(--accent))]" @change="syncWallpaperEdges(metric.key)" />
              四边联动
            </label>
            <div class="grid gap-2" :class="wallpaperDraft[metric.key].linked ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-4'">
              <label v-for="edge in (wallpaperDraft[metric.key].linked ? ['top'] : WALLPAPER_EDGES)" :key="edge" class="min-w-0 text-xs text-medical-700">
                <span class="block pb-1">{{ wallpaperDraft[metric.key].linked ? '四边' : WALLPAPER_EDGE_LABELS[edge] }}</span>
                <span class="flex max-w-32 items-center gap-1 border border-medical-200 bg-surface-1 px-2 focus-within:border-accent">
                  <input
                      v-model.number="wallpaperDraft[metric.key].edges[edge]"
                      :aria-label="metric.label + ' · ' + (wallpaperDraft[metric.key].linked ? '四边' : WALLPAPER_EDGE_LABELS[edge])"
                      class="h-10 min-w-0 flex-1 bg-transparent tabular-nums text-medical-900 outline-none"
                      type="number"
                      :min="metric.min"
                      :max="WALLPAPER_MAX_DISTANCE"
                      step="1"
                      inputmode="numeric"
                      @change="syncWallpaperEdges(metric.key)"
                  />
                  <span class="shrink-0 text-medical-600" aria-hidden="true">px</span>
                </span>
              </label>
            </div>
          </fieldset>
        </section>

        <section aria-labelledby="visualizer-settings-title" class="border-t border-medical-200 pt-5">
          <div class="flex items-baseline justify-between gap-2">
            <h3 id="visualizer-settings-title" class="text-sm font-bold">可视化增益</h3>
            <span class="font-mono text-xs font-bold tabular-nums text-accent-text">{{ visualizerDraft.gain.toFixed(2) }}×</span>
          </div>
          <div class="mt-3 flex items-center gap-3 border border-medical-200 bg-medical-50 px-3 py-2">
            <span class="font-mono text-[10px] text-medical-500">{{ MIN_VISUALIZER_GAIN.toFixed(1) }}×</span>
            <input
                v-model.number="visualizerDraft.gain"
                type="range"
                :min="MIN_VISUALIZER_GAIN"
                :max="MAX_VISUALIZER_GAIN"
                step="0.05"
                class="mp-range flex-1"
                aria-label="可视化增益"
                @input="previewVisualizer"
            />
            <span class="font-mono text-[10px] text-medical-500">{{ MAX_VISUALIZER_GAIN.toFixed(1) }}×</span>
          </div>
          <div class="mt-2 grid grid-cols-4 gap-2">
            <button
                v-for="preset in visualizerPresets"
                :key="preset.gain"
                type="button"
                :aria-pressed="Math.abs(visualizerDraft.gain - preset.gain) < 0.01"
                class="min-h-10 border px-2 text-xs font-bold"
                :class="selected(Math.abs(visualizerDraft.gain - preset.gain) < 0.01)"
                @click="visualizerDraft.gain = preset.gain; previewVisualizer()"
            >{{ preset.label }} {{ preset.gain.toFixed(1) }}×</button>
          </div>
        </section>

        <fieldset class="min-w-0">
          <legend class="mb-2 text-sm font-bold">配色来源</legend>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" :aria-pressed="draft.source === 'manual'" class="min-h-11 border px-3 text-xs font-bold" :class="selected(draft.source === 'manual')" @click="draft.source = 'manual'; preview()">手动配色</button>
            <button type="button" :aria-pressed="draft.source === 'monet'" class="min-h-11 border px-3 text-xs font-bold" :class="selected(draft.source === 'monet')" @click="draft.source = 'monet'; preview()">Monet · 跟随封面</button>
          </div>
          <p v-if="draft.source === 'monet'" class="mt-2 flex items-center gap-2 text-xs text-accent-text"><span class="h-3 w-3 shrink-0 bg-accent" aria-hidden="true"></span>{{ appearance.snapshot.monetAccent ? `封面种子 ${appearance.snapshot.monetAccent.toUpperCase()}` : '当前使用手动种子，等待可读取的封面' }}</p>
        </fieldset>

        <fieldset class="min-w-0">
          <legend class="mb-2 text-sm font-bold">{{ draft.source === 'monet' ? '备用种子色' : '主题强调色' }}</legend>
          <div class="grid grid-cols-4 gap-2 sm:grid-cols-8">
            <button v-for="preset in presets" :key="preset.color" type="button" :aria-pressed="normalizeHex(draft.accent) === preset.color" :aria-label="preset.name" :title="preset.name" class="flex min-h-11 items-center justify-center border-2" :class="normalizeHex(draft.accent) === preset.color ? 'border-medical-900' : 'border-transparent'" :style="{ backgroundColor: preset.color, color: presetForeground(preset.color) }" @click="draft.accent = preset.color; preview()"><Check v-if="normalizeHex(draft.accent) === preset.color" class="h-5 w-5" /></button>
          </div>
          <ThemeColorField v-model="draft.accent" label="自定义强调色" class="mt-3" @update:model-value="preview" />
        </fieldset>

        <fieldset class="min-w-0">
          <legend class="mb-2 text-sm font-bold">背景与面板</legend>
          <div class="grid gap-3 sm:grid-cols-2">
            <ThemeColorField v-for="field in surfaces" :key="field.mode + field.key" v-model="draft[field.mode][field.key]" :label="field.label" @update:model-value="preview" />
          </div>
        </fieldset>

        <section aria-label="主题预览" class="border border-medical-200 bg-medical-50 p-3">
          <div class="flex items-center gap-2"><span class="h-2.5 w-2.5 bg-accent" aria-hidden="true"></span><span class="text-sm font-bold">MUSIC PARTY</span><span class="ml-auto text-xs text-medical-500">主题预览</span></div>
          <div class="mt-3 flex items-center gap-3 border border-medical-200 bg-surface-1 p-3"><div class="flex-1"><p class="text-sm font-bold">一起听歌</p><p class="text-xs text-medical-500">正文、面板、焦点和按钮同步更新</p><p class="mt-1 font-mono text-[11px] text-medical-600">&gt; AUDIO_TELEMETRY · 01:24 / 03:45</p><p class="mt-1 font-lyric text-xs text-medical-800">♪ 此刻的旋律与歌词同步流淌</p></div><span class="shrink-0 bg-accent px-3 py-2 text-xs font-bold text-accent-fg">主操作</span></div>
          <div class="mt-2 flex flex-wrap gap-3 text-xs"><span class="text-accent-text">强调文字</span><span class="text-success">成功</span><span class="text-warn">警告</span><span class="text-danger">错误</span></div>
        </section>

        <details class="border-t border-medical-200 pt-3">
          <summary class="flex min-h-11 cursor-pointer items-center text-sm font-bold">导入／导出主题</summary>
          <label class="mt-2 block text-xs text-medical-600" for="theme-json">主题 JSON</label>
          <textarea id="theme-json" v-model="jsonDraft" rows="5" spellcheck="false" class="mt-1 w-full resize-y border border-medical-200 bg-medical-50 p-2 font-mono text-xs text-medical-900" placeholder="粘贴主题 JSON"></textarea>
          <div class="mt-2 flex flex-wrap gap-2">
            <button type="button" class="min-h-11 border border-medical-200 px-3 text-xs font-bold hover:border-accent" @click="importJson(jsonDraft)">预览导入</button>
            <button type="button" class="min-h-11 border border-medical-200 px-3 text-xs font-bold hover:border-accent" @click="exportJson">导出 JSON</button>
            <label class="flex min-h-11 cursor-pointer items-center border border-medical-200 px-3 text-xs font-bold hover:border-accent">读取文件<input type="file" accept="application/json,.json" class="sr-only" aria-label="读取主题文件" @change="importFile" /></label>
          </div>
        </details>
        <p v-if="error" role="alert" class="border border-danger-border bg-danger-bg p-3 text-xs text-danger">{{ error }}</p>
        <p v-if="appearance.snapshot.persistenceError" role="alert" class="border border-warn-border bg-warn-bg p-3 text-xs text-warn">{{ appearance.snapshot.persistenceError }}</p>
      </div>

      <footer class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-medical-200 px-4 py-3 md:px-5">
        <button type="button" class="min-h-11 px-2 text-xs font-bold text-medical-600 hover:text-accent-text" @click="reset">恢复默认</button>
        <div class="flex gap-2"><button type="button" class="min-h-11 border border-medical-200 px-3 text-xs font-bold text-medical-600 hover:border-medical-400" @click="appearance.cancel">取消</button><button type="button" class="min-h-11 bg-accent px-4 text-xs font-bold text-accent-fg hover:bg-accent-hover" @click="save">保存设置</button></div>
      </footer>
    </div>
  </dialog>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { Check, X, Sun, Moon, Monitor } from 'lucide-vue-next';
import { useAppearanceStore } from '../stores/appearance.js';
import { useWallpaperStore } from '../stores/wallpaper.js';
import { useVisualizerStore } from '../stores/visualizer.js';
import { useLyricSettingsStore } from '../stores/lyricSettings.js';
import { normalizeWallpaperSettings, WALLPAPER_EDGES, WALLPAPER_EDGE_LABELS, WALLPAPER_MAX_DISTANCE } from '../logic/wallpaper.js';
import {
    MIN_VISUALIZER_GAIN,
    MAX_VISUALIZER_GAIN,
    VISUALIZER_GAIN_PRESETS,
    normalizeVisualizerSettings
} from '../logic/visualizerSettings.js';
import {
    LYRIC_TIME_OFFSET_STEP_MS,
    formatLyricTimeOffset,
    normalizeLyricSettings,
    normalizeLyricTimeOffsetMs
} from '../logic/lyricSettings.js';
import { APPEARANCES, DEFAULT_APPEARANCE, FONT_SLOTS, THEME_PRESETS, isGenericFontFamily, normalizeAppearance, normalizeFontFamily, normalizeHex, parseAppearance, readableColor, hexRgb, rgbHex } from '../logic/theme.js';
import { DEFAULT_PAGE_WEBFONTS, supportsLocalFontAccess, queryInstalledFontFamilies, detectLocalFont } from '../logic/localFonts.js';
import { formatFontFileSize, listUploadedFonts, importFontFile, deleteUploadedFont } from '../logic/uploadedFonts.js';
import { matchOnlineFont, loadFontSource, getLoadedRemoteFamilies } from '../logic/onlineFonts.js';
import ThemeColorField from './ThemeColorField.vue';
import { useFocusTrap } from '../composables/useFocusTrap.js';

const appearance = useAppearanceStore();
const wallpaper = useWallpaperStore();
const visualizerStore = useVisualizerStore();
const lyricSettingsStore = useLyricSettingsStore();
const wallpaperDraft = reactive(normalizeWallpaperSettings(wallpaper.settings));
const visualizerDraft = reactive(normalizeVisualizerSettings(visualizerStore.settings));
const lyricDraft = reactive(normalizeLyricSettings(lyricSettingsStore.settings));
const visualizerPresets = VISUALIZER_GAIN_PRESETS;
const localFontsSupported = supportsLocalFontAccess();
const installedFonts = ref([]);
const loadingLocalFonts = ref(false);
const localFontNotice = ref(localFontsSupported ? '' : '当前浏览器不支持自动读取本机字体列表，可直接输入字体名（自动匹配本机与在线字体）或导入字体文件。');
const uploadedFonts = ref([]);
const importingFontFile = ref(false);
const uploadFontNotice = ref('');
const activeFontPicker = ref('');
const fontSearch = ref('');
const fontSlots = [
    { key: 'sans', label: '界面字体 (Sans)', placeholder: '默认：Noto Sans SC（如 霞鹜文楷 / Noto Serif SC）' },
    { key: 'mono', label: '等宽字体 (Mono)', placeholder: '默认：JetBrains Mono（如 Fira Code / Maple Mono）' },
    { key: 'lyric', label: '歌词字体 (Lyric)', placeholder: '默认：Noto Sans SC（如 京华老宋体 / 霞鹜文楷）' }
];
const fontSlotStatus = reactive({
    sans: { loading: false, tone: 'muted', text: '' },
    mono: { loading: false, tone: 'muted', text: '' },
    lyric: { loading: false, tone: 'muted', text: '' }
});
const slotTokens = { sans: 0, mono: 0, lyric: 0 };
const filteredInstalledFonts = computed(() => {
    const q = fontSearch.value.trim().toLowerCase();
    const list = q ? installedFonts.value.filter(name => name.toLowerCase().includes(q)) : installedFonts.value;
    return list.slice(0, 120);
});
function cancelFontMatches() {
    for (const slotKey of FONT_SLOTS) {
        slotTokens[slotKey]++;
        fontSlotStatus[slotKey].loading = false;
    }
}
function setSlotSource(slotKey, source) {
    if (source) {
        if (!draft.fonts.sources) draft.fonts.sources = {};
        draft.fonts.sources[slotKey] = source;
    } else if (draft.fonts.sources) {
        delete draft.fonts.sources[slotKey];
        if (!Object.keys(draft.fonts.sources).length) delete draft.fonts.sources;
    }
}
function describeSourceStatus(slotKey) {
    const name = normalizeFontFamily(draft.fonts[slotKey]);
    const src = draft.fonts.sources?.[slotKey];
    if (!name) {
        fontSlotStatus[slotKey] = { loading: false, tone: 'muted', text: '' };
        return;
    }
    if (src?.provider === 'loli') {
        fontSlotStatus[slotKey] = { loading: false, tone: 'ok', text: `来源：fonts.loli.net（${src.displayName || src.family}）` };
    } else if (src?.provider === 'zeoseven') {
        fontSlotStatus[slotKey] = { loading: false, tone: 'ok', text: `来源：ZeoSeven Fonts（${src.displayName || src.family}）` };
    } else if (src?.provider === 'upload') {
        fontSlotStatus[slotKey] = { loading: false, tone: 'ok', text: `来源：已导入字体文件（${src.displayName || name}）` };
    } else if (isGenericFontFamily(name)) {
        fontSlotStatus[slotKey] = { loading: false, tone: 'ok', text: `来源：系统通用字体（${name}）` };
    } else {
        fontSlotStatus[slotKey] = { loading: false, tone: 'muted', text: `当前字体：${name}` };
    }
}
function isUploadActive(slotKey, id) {
    const src = draft.fonts.sources?.[slotKey];
    return src?.provider === 'upload' && src.id === id;
}
async function refreshUploadedFonts() {
    uploadedFonts.value = await listUploadedFonts();
}
async function loadLocalFonts() {
    loadingLocalFonts.value = true;
    localFontNotice.value = '';
    const res = await queryInstalledFontFamilies();
    installedFonts.value = res.families;
    localFontNotice.value = res.error;
    if (res.families.length && !activeFontPicker.value) activeFontPicker.value = 'sans';
    loadingLocalFonts.value = false;
}
function toggleFontPicker(slotKey) {
    activeFontPicker.value = activeFontPicker.value === slotKey ? '' : slotKey;
    fontSearch.value = '';
}
function selectInstalledFont(slotKey, family) {
    slotTokens[slotKey]++;
    draft.fonts[slotKey] = family;
    setSlotSource(slotKey, null);
    fontSlotStatus[slotKey] = { loading: false, tone: 'ok', text: `来源：本机字体（${family}）` };
    preview();
}
function resetFontSlot(slotKey) {
    slotTokens[slotKey]++;
    draft.fonts[slotKey] = '';
    setSlotSource(slotKey, null);
    fontSlotStatus[slotKey] = { loading: false, tone: 'muted', text: '' };
    preview();
}
function applyUploadedFont(slotKey, item) {
    slotTokens[slotKey]++;
    draft.fonts[slotKey] = item.name;
    setSlotSource(slotKey, {
        provider: 'upload',
        id: item.id,
        family: item.cssFamily,
        displayName: item.name,
        format: 'upload'
    });
    fontSlotStatus[slotKey] = { loading: false, tone: 'ok', text: `来源：已导入字体文件（${item.name}）` };
    preview();
}
async function onImportFontFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    importingFontFile.value = true;
    uploadFontNotice.value = '';
    try {
        const meta = await importFontFile(file);
        await refreshUploadedFonts();
        if (!draft.fonts.sans) {
            applyUploadedFont('sans', meta);
            uploadFontNotice.value = meta.persisted
                ? `已导入并应用到界面：${meta.name}（点击「保存设置」持久化）`
                : `已导入并应用到界面：${meta.name}（当前浏览器限制持久化，仅本次页面有效）`;
        } else {
            uploadFontNotice.value = meta.persisted
                ? `已导入字体「${meta.name}」，可点击上方「界面」「等宽」或「歌词」应用。`
                : `已导入字体「${meta.name}」（当前浏览器限制持久化，仅本次页面有效）。`;
        }
    } catch (e) {
        uploadFontNotice.value = e?.message || '导入字体文件失败。';
    } finally {
        importingFontFile.value = false;
    }
}
async function removeUploadedFont(id) {
    await deleteUploadedFont(id);
    await refreshUploadedFonts();
    let changed = false;
    for (const slotKey of FONT_SLOTS) {
        if (isUploadActive(slotKey, id)) {
            resetFontSlot(slotKey);
            changed = true;
        }
    }
    if (!changed) uploadFontNotice.value = '已移除导入的字体文件。';
}
function findUploadedByName(name) {
    const lower = name.toLowerCase();
    return uploadedFonts.value.find(item => item.name.toLowerCase() === lower) || null;
}
function checkLocalOrUploaded(slotKey, cleaned) {
    const uploaded = findUploadedByName(cleaned);
    if (uploaded) {
        setSlotSource(slotKey, {
            provider: 'upload',
            id: uploaded.id,
            family: uploaded.cssFamily,
            displayName: uploaded.name,
            format: 'upload'
        });
        fontSlotStatus[slotKey] = { loading: false, tone: 'ok', text: `来源：已导入字体文件（${uploaded.name}）` };
        return true;
    }
    if (isGenericFontFamily(cleaned)) {
        setSlotSource(slotKey, null);
        fontSlotStatus[slotKey] = { loading: false, tone: 'ok', text: `来源：系统通用字体（${cleaned}）` };
        return true;
    }
    const ignoreFamilies = [...DEFAULT_PAGE_WEBFONTS, ...getLoadedRemoteFamilies()];
    if (detectLocalFont(cleaned, { installedFonts: installedFonts.value, ignoreFamilies })) {
        setSlotSource(slotKey, null);
        fontSlotStatus[slotKey] = { loading: false, tone: 'ok', text: `来源：本机字体（${cleaned}）` };
        return true;
    }
    return false;
}
function onFontInput(slotKey) {
    slotTokens[slotKey]++;
    const raw = draft.fonts[slotKey];
    if (!raw || !raw.trim()) {
        setSlotSource(slotKey, null);
        fontSlotStatus[slotKey] = { loading: false, tone: 'muted', text: '' };
        preview();
        return;
    }
    let cleaned;
    try {
        cleaned = normalizeFontFamily(raw, { strict: true });
    } catch (e) {
        setSlotSource(slotKey, null);
        fontSlotStatus[slotKey] = { loading: false, tone: 'error', text: e.message };
        return;
    }
    if (checkLocalOrUploaded(slotKey, cleaned)) {
        preview();
        return;
    }
    setSlotSource(slotKey, null);
    preview();
    fontSlotStatus[slotKey] = {
        loading: false,
        tone: 'muted',
        text: '未检测到该本机字体，可点击「搜索匹配」查询 fonts.loli.net / ZeoSeven 在线索引。'
    };
}
async function resolveFontSlot(slotKey) {
    const raw = draft.fonts[slotKey];
    if (!raw || !raw.trim()) return;
    let cleaned;
    try {
        cleaned = normalizeFontFamily(raw, { strict: true });
    } catch (e) {
        fontSlotStatus[slotKey] = { loading: false, tone: 'error', text: e.message };
        return;
    }
    if (checkLocalOrUploaded(slotKey, cleaned)) {
        preview();
        return;
    }
    if (cleaned.length < 2) {
        fontSlotStatus[slotKey] = { loading: false, tone: 'muted', text: '请输入至少 2 个字符后再点击「搜索匹配」。' };
        return;
    }

    const token = ++slotTokens[slotKey];
    fontSlotStatus[slotKey] = { loading: true, tone: 'muted', text: '正在匹配在线字体…' };
    const res = await matchOnlineFont(cleaned);
    if (token !== slotTokens[slotKey] || !appearance.isOpen) return;

    if (!res.matched) {
        setSlotSource(slotKey, null);
        fontSlotStatus[slotKey] = {
            loading: false,
            tone: 'muted',
            text: res.networkError
                ? '在线字体匹配暂时不可用，当前仅尝试本机字体。'
                : (res.catalogReady === false
                    ? '在线字体目录正在初始化，请稍后点击「搜索匹配」重试。'
                    : `未在本机、fonts.loli.net 或 ZeoSeven 中找到「${cleaned}」，将回退默认字体（也可导入字体文件）。`)
        };
        preview();
        return;
    }

    const providerLabel = res.provider === 'loli' ? 'fonts.loli.net' : 'ZeoSeven Fonts';
    const source = res.provider === 'loli'
        ? { provider: 'loli', family: res.family, displayName: res.displayName || res.family, format: 'css', url: res.url }
        : {
            provider: 'zeoseven',
            id: res.id,
            family: res.format === 'woff2' ? `mp-zsft-${res.id}` : (res.family || res.displayName),
            displayName: res.displayName || res.family || res.id,
            format: res.format === 'woff2' ? 'woff2' : 'css',
            url: res.url
        };

    fontSlotStatus[slotKey] = { loading: true, tone: 'muted', text: `已匹配 ${providerLabel}（${source.displayName}），正在拉取字体…` };
    const resolvedFamily = await loadFontSource(source);
    if (token !== slotTokens[slotKey] || !appearance.isOpen) return;

    if (!resolvedFamily) {
        setSlotSource(slotKey, null);
        fontSlotStatus[slotKey] = { loading: false, tone: 'error', text: `从 ${providerLabel} 拉取「${source.displayName}」失败，请检查网络后重试。` };
        preview();
        return;
    }

    source.family = resolvedFamily;
    setSlotSource(slotKey, source);
    fontSlotStatus[slotKey] = { loading: false, tone: 'ok', text: `来源：${providerLabel}（${source.displayName}）` };
    preview();
}
const wallpaperMetrics = [
    { key: 'deadZone', label: '死区', min: 0 },
    { key: 'reaction', label: '反应距离', min: 1 }
];
function syncWallpaperEdges(metric) {
    wallpaperDraft[metric] = normalizeWallpaperSettings(wallpaperDraft)[metric];
}
function previewVisualizer() {
    Object.assign(visualizerDraft, visualizerStore.preview(visualizerDraft));
}
function previewLyricSettings() {
    Object.assign(lyricDraft, lyricSettingsStore.preview(lyricDraft));
}
function adjustLyricTimeOffset(deltaMs) {
    lyricDraft.timeOffsetMs = normalizeLyricTimeOffsetMs((lyricDraft.timeOffsetMs || 0) + deltaMs);
    previewLyricSettings();
}
function resetLyricTimeOffset() {
    lyricDraft.timeOffsetMs = 0;
    previewLyricSettings();
}
const dialog = ref(null), error = ref(''), notice = ref(''), jsonDraft = ref('');
let fileRequest = 0;
useFocusTrap(computed(() => appearance.isOpen), dialog);
const draft = reactive(normalizeAppearance(appearance.snapshot.appearance));
function previewGlass(event) {
    document.body.style.setProperty('--glass-face', String((100 - event.target.valueAsNumber) / 100));
}
const presets = THEME_PRESETS;
const appearances = Object.entries(APPEARANCES).map(([id, item]) => ({ id, label: item.label }));
const modes = [{ value: 'system', label: '系统', icon: Monitor }, { value: 'light', label: '浅色', icon: Sun }, { value: 'dark', label: '深色', icon: Moon }];
const surfaces = [
    { mode: 'light', key: 'background', label: '浅色背景' }, { mode: 'light', key: 'surface', label: '浅色面板' },
    { mode: 'dark', key: 'background', label: '深色背景' }, { mode: 'dark', key: 'surface', label: '深色面板' }
];
const selected = active => active ? 'border-accent bg-accent/10 text-accent-text' : 'border-medical-200 bg-medical-50 text-medical-600 hover:border-medical-300';
const presetForeground = hex => rgbHex(readableColor([24, 18, 12], [hexRgb(hex)]));
const preview = () => {
    try { const valid = normalizeAppearance(draft, { strict: true }); error.value = ''; appearance.preview(valid); return true; }
    catch (e) { error.value = e.message; return false; }
};
const reset = () => {
    cancelFontMatches();
    Object.assign(draft, normalizeAppearance(DEFAULT_APPEARANCE));
    Object.assign(wallpaperDraft, normalizeWallpaperSettings());
    Object.assign(visualizerDraft, normalizeVisualizerSettings());
    Object.assign(lyricDraft, normalizeLyricSettings());
    for (const slotKey of FONT_SLOTS) describeSourceStatus(slotKey);
    visualizerStore.preview(visualizerDraft);
    lyricSettingsStore.preview(lyricDraft);
    notice.value = '已恢复默认值，点击保存后生效。';
    preview();
};
const save = () => {
    if (!preview()) return;
    const next = normalizeWallpaperSettings(wallpaperDraft);
    if (JSON.stringify(next) !== JSON.stringify(wallpaper.settings) && !wallpaper.save(next)) {
        error.value = '无法保存壁纸设置，请检查浏览器存储权限后重试。';
        return;
    }
    const nextVis = normalizeVisualizerSettings(visualizerDraft);
    if (JSON.stringify(nextVis) !== JSON.stringify(visualizerStore.settings) && !visualizerStore.save(nextVis)) {
        error.value = '无法保存可视化增益设置，请检查浏览器存储权限后重试。';
        return;
    }
    const nextLyric = normalizeLyricSettings(lyricDraft);
    if (JSON.stringify(nextLyric) !== JSON.stringify(lyricSettingsStore.settings) && !lyricSettingsStore.save(nextLyric)) {
        error.value = '无法保存歌词设置，请检查浏览器存储权限后重试。';
        return;
    }
    appearance.save();
};
const importJson = text => {
    try {
        cancelFontMatches();
        const valid = parseAppearance(text);
        Object.assign(draft, valid);
        for (const slotKey of FONT_SLOTS) describeSourceStatus(slotKey);
        preview();
        notice.value = '主题已导入预览，尚未保存。';
    }
    catch (e) { error.value = e.message; }
};
const importFile = async event => {
    const request = ++fileRequest;
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 16_384) { error.value = '主题文件过大（最多 16 KB）'; return; }
    try {
        const text = await file.text();
        if (request === fileRequest && appearance.isOpen) importJson(text);
    } catch { if (request === fileRequest && appearance.isOpen) error.value = '无法读取主题文件'; }
};
const exportJson = () => {
    if (!preview()) return;
    const exported = normalizeAppearance(draft);
    let strippedUpload = false;
    if (exported.fonts.sources) {
        for (const slotKey of FONT_SLOTS) {
            if (exported.fonts.sources[slotKey]?.provider === 'upload') {
                delete exported.fonts.sources[slotKey];
                strippedUpload = true;
            }
        }
        if (!Object.keys(exported.fonts.sources).length) delete exported.fonts.sources;
    }
    const text = JSON.stringify(exported, null, 2);
    jsonDraft.value = text;
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = 'music-party-theme.json'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notice.value = strippedUpload
        ? '已导出主题 JSON（本地导入的字体文件未包含在 JSON 内）；下方文本也可直接复制。'
        : '已导出主题 JSON；下方文本也可直接复制。';
};
const onBackdrop = event => {
    if (event.target !== dialog.value) return;
    const rect = dialog.value.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) appearance.cancel();
};
watch(() => appearance.isOpen, async open => {
    fileRequest++;
    cancelFontMatches();
    if (open) {
        Object.assign(draft, normalizeAppearance(appearance.snapshot.appearance));
        Object.assign(wallpaperDraft, normalizeWallpaperSettings(wallpaper.settings));
        Object.assign(visualizerDraft, normalizeVisualizerSettings(visualizerStore.settings));
        Object.assign(lyricDraft, normalizeLyricSettings(lyricSettingsStore.settings));
        error.value = notice.value = jsonDraft.value = uploadFontNotice.value = '';
        for (const slotKey of FONT_SLOTS) describeSourceStatus(slotKey);
        refreshUploadedFonts();
        await nextTick();
        if (appearance.isOpen && !dialog.value.open) dialog.value.showModal();
    } else {
        visualizerStore.cancel();
        lyricSettingsStore.cancel();
        dialog.value?.close();
    }
}, { flush: 'post' });
watch(() => appearance.externalRevision, () => {
    fileRequest++;
    cancelFontMatches();
    Object.assign(draft, normalizeAppearance(appearance.snapshot.appearance));
    for (const slotKey of FONT_SLOTS) describeSourceStatus(slotKey);
    if (appearance.isOpen) notice.value = '另一个标签页改过主题，这里已经跟上了。';
});
onBeforeUnmount(() => { fileRequest++; cancelFontMatches(); dialog.value?.close(); });
</script>

<style scoped>
.theme-dialog { width: min(36rem, calc(100vw - 1.5rem)); max-height: min(90dvh, 48rem); padding: 0; overflow: hidden; }
.theme-dialog::backdrop { background: rgb(var(--scrim) / .7); }
</style>
