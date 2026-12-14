import { onMounted, onBeforeUnmount, watch } from 'vue';
import { useAccountStore, accountPath } from '../stores/account';
import { useUserStore } from '../stores/user';

export function useListening(audioRef, player, canHear) {
  const account = useAccountStore();
  const user = useUserStore();
  let previous;
  let queued = [];
  let sending = false;
  const endpoint = `${accountPath}/listening`;

  function sample() {
    const audio = audioRef.value;
    const profile = account.profile;
    const playback = player.nowPlaying?.playbackId;
    const socket = user.currentUser.sessionId;
    if (!profile?.recordingSince || !playback || !socket || !player.connected || player.clockOffset == null
        || !audio || audio.paused || audio.ended || audio.seeking || audio.error || player.audioBlocked
        || audio.readyState < 2 || !canHear()) {
      previous = null;
      return;
    }
    const time = performance.now();
    const media = audio.currentTime * 1000;
    const last = previous;
    previous = { playback, socket, time, media, offset: player.clockOffset };
    if (!last || last.playback !== playback || last.socket !== socket) return;
    const elapsed = Math.round(time - last.time);
    const advanced = Math.round(media - last.media);
    if (elapsed < 1000) { previous = last; return; }
    if (elapsed > 15_000 || advanced < elapsed / 2 || advanced > elapsed * 1.3 || advanced > elapsed + 400) return;
    const start = Math.round(last.time + last.offset);
    if (start < profile.recordingSince) return;
    const tail = queued.at(-1);
    if (!sending && tail?.socket === socket && tail.playback === playback && start === tail.end && tail.elapsed + elapsed <= 30_000) {
      tail.elapsed += elapsed;
      tail.advanced += advanced;
      tail.end += elapsed;
    } else {
      queued.push({ id: crypto.randomUUID(), socket, playback, start, end: start + elapsed, elapsed, advanced });
      if (queued.length > 96) queued.shift();
    }
  }

  function flush() {
    const profile = account.profile;
    if (!profile?.recordingSince || sending || !queued.length) return;
    const samples = queued.slice(0, 32);
    sending = true;
    fetch(endpoint, {
      method: 'POST', keepalive: true, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-MusicParty-Intent': '1' },
      body: JSON.stringify({ accountId: profile.id, epoch: profile.historyEpoch, samples })
    }).then(response => {
      if (response.ok || (response.status >= 400 && response.status < 500)) {
        const sent = new Set(samples.map(item => item.id));
        queued = queued.filter(item => !sent.has(item.id));
      }
      if (response.status === 401) account.refresh().catch(() => {});
    }).catch(() => {}).finally(() => { sending = false; });
  }

  function boundary() { previous = null; flush(); }
  const events = ['pause', 'ended', 'waiting', 'seeking', 'emptied', 'error'];
  let interval;
  let audio;
  watch(() => `${account.sessionId}/${account.profile?.historyEpoch}`, () => { previous = null; queued = []; }, { flush: 'sync' });
  watch(() => [player.nowPlaying?.playbackId, player.connected, canHear()], boundary, { flush: 'sync' });
  onMounted(() => {
    audio = audioRef.value;
    audio.addEventListener('timeupdate', sample);
    events.forEach(event => audio.addEventListener(event, boundary));
    window.addEventListener('pagehide', flush);
    interval = setInterval(flush, 20_000);
  });
  onBeforeUnmount(() => {
    audio?.removeEventListener('timeupdate', sample);
    events.forEach(event => audio?.removeEventListener(event, boundary));
    window.removeEventListener('pagehide', flush);
    clearInterval(interval);
    flush();
  });
}
