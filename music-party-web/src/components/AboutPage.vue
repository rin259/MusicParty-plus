<template>
  <dialog ref="guidePage" aria-labelledby="guide-heading" class="guide-page bg-medical-50 text-medical-900 mp-scroll" @cancel.prevent="$emit('close')" @close="$emit('closed')">
    <div class="mx-auto max-w-3xl px-4 py-6 md:px-8">
      <header class="flex items-center justify-between gap-3 border-b border-medical-200 pb-4">
        <div>
          <div class="mb-2 flex items-center gap-2 font-mono text-xs text-medical-600">
            <span class="h-3 w-3 bg-accent"></span>MUSIC PARTY
          </div>
          <h1 id="guide-heading" class="mp-lock m-0 text-2xl font-bold">使用说明</h1>
        </div>
        <button type="button" class="flex min-h-11 items-center gap-2 border border-medical-200 bg-surface-1 px-3 text-sm hover:border-accent hover:text-accent-text" @click="$emit('close')">
          <X class="h-4 w-4" aria-hidden="true" />关闭
        </button>
      </header>

      <section v-for="section in guide" :key="section.title" class="border-b border-medical-200 py-5">
        <h2 class="m-0 mb-3 text-base font-bold">{{ section.title }}</h2>
        <dl class="m-0 grid gap-3 text-sm leading-relaxed">
          <div v-for="[label, text] in section.rows" :key="label" class="grid grid-cols-[4em_1fr] gap-3">
            <dt class="font-medium text-accent-text">{{ label }}</dt>
            <dd class="m-0 text-medical-700">{{ text }}</dd>
          </div>
        </dl>
      </section>

      <button v-if="inRoom" type="button" class="mt-4 min-h-11 border border-medical-200 px-3 text-sm hover:border-accent hover:text-accent-text" @click="$emit('tutorial')">重看新手引导</button>

      <section id="sec-credits" class="py-5">
        <h2 class="m-0 mb-3 text-base font-bold">制作与贡献 <span class="ml-1 font-mono text-xs text-medical-500">CREDITS</span></h2>
        <dl class="m-0 grid gap-2 text-sm">
          <div v-for="credit in credits" :key="credit.name" class="grid grid-cols-[4em_1fr] gap-3">
            <dt class="text-medical-600">{{ credit.role }}</dt>
            <dd class="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <strong>{{ credit.name }}</strong>
              <span v-if="credit.contact" class="font-mono text-xs text-medical-600">{{ credit.contact }}</span>
            </dd>
          </div>
        </dl>
        <a href="https://github.com/rin259/MusicParty-plus" target="_blank" rel="noopener noreferrer"
           class="mt-2 inline-flex min-h-11 items-center gap-2 text-sm text-accent-text hover:underline">
          项目源码与反馈 <ExternalLink class="h-4 w-4" aria-hidden="true" />
        </a>
      </section>

      <details id="sec-legal" class="border-t border-medical-200 text-medical-600">
        <summary class="cursor-pointer py-3 text-sm">版权与免责声明</summary>
        <div class="space-y-2 text-xs leading-relaxed">
          <p class="m-0">本项目基于开源项目二次开发，遵循原有许可。</p>
          <p class="m-0">本站是一个自行搭建的多人在线听歌工具，仅供个人学习、研究与私人小范围使用，不提供任何音视频内容。</p>
          <p class="m-0">所有音频与曲目信息均来自第三方平台，版权归原权利人所有。使用者应自行确认其使用行为符合当地法律与各平台的服务条款；请勿用于商业传播或大规模再分发。</p>
          <p class="m-0">播放依赖第三方平台，可能随对方调整而暂时失效。作者不对可用性、完整性或任何间接损失作出保证。</p>
          <p class="m-0">搭建本站的人对其上的内容、访问权限与数据留存负责。对外公开前请自行评估风险，并确保不侵犯他人权益。</p>
          <p class="m-0">本项目与网易云音乐、哔哩哔哩、SoundCloud、YouTube 及其关联公司无任何隶属或合作关系。</p>
        </div>
      </details>
    </div>
  </dialog>
</template>

<script setup>
import { ExternalLink, X } from 'lucide-vue-next';
import { ref, watch } from 'vue';

const props = defineProps({ open: Boolean, inRoom: Boolean });
defineEmits(['close', 'closed', 'tutorial']);
const guidePage = ref(null);
watch(() => props.open, (open, _, onCleanup) => {
  const page = guidePage.value;
  if (open) {
    if (!page.open) page.showModal();
    page.scrollTop = 0;
    page.classList.add('guide-visible');
    return;
  }
  page.classList.remove('guide-visible');
  const finish = () => { if (!props.open) page.close(); };
  const exit = page.getAnimations().find(a => a.transitionProperty === 'transform');
  if (!exit) return finish();
  exit.onfinish = exit.oncancel = finish;
  onCleanup(() => { exit.onfinish = exit.oncancel = null; });
}, { flush: 'post' });

const guide = [
  {
    title: '和朋友一起听',
    rows: [
      ['进房', '输入房间码或打开邀请链接即可进房。要开自己的房间，在大厅登录后选择「创建并进入」。'],
      ['邀请', '点房名旁的「邀请」，也可以从「更多 → 这个房间」找到邀请链接和房间码。'],
      ['点歌', '点「添加歌曲」（放大镜），搜歌名或歌手，再点歌曲旁的「＋」。也可以粘贴歌曲链接或 BV 号。'],
      ['换房', '点顶部房名，选择另一个房间。']
    ]
  },
  {
    title: '哪些操作会影响大家？',
    rows: [
      ['全房同步', '大家共用一个播放队列。暂停、拖动进度条、切歌和更改播放模式都会影响全房。'],
      ['本机音量', '调音量或静音，只影响你的设备。'],
      ['投票切歌', '房间开启投票后，你点的歌可以直接切。别人点的歌需要投票，有倒计时就等它结束再投。']
    ]
  }
];

const credits = [
  { role: '二次开发', name: 'Asterism', contact: 'rin@rin.red · QQ 3184015596' },
  { role: 'UI 设计', name: '@FORMORPHYTES STUDIO' },
  { role: '功能贡献', name: 'WhEN', contact: 'QQ 3960003260' }
];
</script>

<style scoped>
.guide-page {
  position: fixed; inset: 0; margin: 0; border: 0;
  width: 100vw; height: 100%; max-width: none; max-height: none;
  padding: var(--inset-top) var(--inset-right) var(--inset-bottom) var(--inset-left);
  overflow-y: auto; overscroll-behavior: contain;
  transform: translateX(100%);
  transition: transform 250ms var(--mp-exit);
}
.guide-page.guide-visible { transform: translateX(0); transition: transform 410ms cubic-bezier(.18,.76,.22,1); }
@starting-style { .guide-page.guide-visible { transform: translateX(100%); } }
.guide-page::backdrop { background: rgb(var(--scrim) / .32); opacity: 0; transition: opacity 240ms var(--mp-blend); }
.guide-visible::backdrop { opacity: 1; }
.guide-page[open] > div { animation: none; }
.guide-visible section, .guide-visible details { animation: guide-reveal 360ms 80ms var(--mp-settle) backwards; }
.guide-visible section:nth-of-type(2) { animation-delay: 120ms; }
.guide-visible #sec-credits, .guide-visible details { animation-delay: 155ms; }
@keyframes guide-reveal { from { opacity: 0; transform: translateX(28px); } }
</style>
