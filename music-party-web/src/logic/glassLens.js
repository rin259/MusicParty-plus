// Vue host adapter. The upstream MIT engine is unmodified, pinned in vendor/liquid-glass.
import { DESIGN_HEIGHT, getGlassEngine, SPRINGS, stepSpring, surfaceColorOf } from '../vendor/liquid-glass/engine.ts';

const mounted = new Map();
const resize = new ResizeObserver(entries => {
  for (const { target } of entries) mounted.get(target)?.refresh();
});
const visibility = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) mounted.get(target)?.show(isIntersecting);
});
const theme = new MutationObserver(() => {
  for (const lens of mounted.values()) lens.refresh();
});

// The portion beneath the drag handle is two solid track colours. Reconstruct it
// locally instead of walking the DOM or uploading the whole audio canvas.
function seekOptics(css, width, height, volume) {
  const track = `rgb(${css.getPropertyValue('--medical-200')})`;
  const accent = `rgb(${css.getPropertyValue('--accent')})`;
  const panel = `rgb(${css.getPropertyValue('--surface-1')})`;
  return {
    paint(back) {
      back.fillStyle = panel;
      back.fillRect(0, 0, width, height);
      back.fillStyle = track;
      const thickness = volume ? 4 : 6;
      back.fillRect(0, (height - thickness) / 2, width, thickness);
      back.fillStyle = accent;
      if (volume) back.fillRect(width / 2 - 3, height / 2 - 7, 6, 14);
      else back.fillRect(0, height / 2 - 3, width / 2, 6);
    },
    refract: 28, magnify: .18, dispersion: .1, blurCenter: 0, blurEdge: 0, frost: 0
  };
}

// Reproduce only the section of the static registration plate underneath the lens.
// The audio canvas remains live behind the clear centre, without readbacks.
function boardOptics(grid, css, box, width, height) {
  if (!grid) return;
  const bounds = grid.getBoundingClientRect();
  if (box.right <= bounds.left || box.left >= bounds.right || box.bottom <= bounds.top || box.top >= bounds.bottom) return;
  const pitch = parseFloat(getComputedStyle(grid).backgroundSize);
  const x = (bounds.left - box.left) % pitch;
  const y = (bounds.top - box.top) % pitch;
  const paper = `rgb(${css.getPropertyValue('--medical-50')})`;
  const ink = `rgb(${css.getPropertyValue('--medical-900')})`;
  const alpha = .04 * Number(getComputedStyle(grid.parentElement).opacity);
  return {
    paint(back) {
      back.save();
      back.fillStyle = paper;
      back.fillRect(0, 0, width, height);
      back.fillStyle = ink;
      back.globalAlpha = alpha;
      for (let i = x; i < width; i += pitch) back.fillRect(i, 0, 1, height);
      for (let j = y; j < height; j += pitch) back.fillRect(0, j, width, 1);
      back.restore();
    },
    refract: 18, magnify: 0, dispersion: .13, blurCenter: 0, blurEdge: 0, frost: 0,
    bezel: { depth: Math.min(10, height / 3), bend: 6, split: .02, shine: .22 }
  };
}

export function mountLens(host, canvas, { seek, card, cue, volume, floating } = {}, onReady) {
  const engine = getGlassEngine();
  const ctx = engine && canvas.getContext('2d');
  if (!ctx) return;
  const spring = { x: 0, v: 0 };
  let hover = false;
  let pressed = false;
  let base;
  const refresh = () => {
    view.dirty = true;
    if (view.visible) engine.wake();
  };
  const view = {
    canvas, ctx, visible: true, dirty: true, button: !seek && !card && !cue,
    step(dt, still) {
      const target = still || card || !view.visible || host.disabled ? 0 : pressed ? 1 : hover ? .42 : 0;
      return stepSpring(spring, target, SPRINGS.press, dt);
    },
    lens(read) {
      if (read || !base) {
        const box = host.getBoundingClientRect();
        const width = host.offsetWidth, height = host.offsetHeight;
        if (!width || !height) return null;
        const css = getComputedStyle(host);
        const surface = engine.resolveColor(surfaceColorOf(host.parentElement)).slice(0, 3);
        const fill = engine.resolveColor(host.classList.contains('source-cue') ? `rgb(${css.getPropertyValue('--accent')})` : css.backgroundColor);
        const grid = card || floating ? document.querySelector('[data-console-stage] [data-stage-grid]') : null;
        base = {
          left: -host.clientLeft, top: -host.clientTop, width, height,
          cx: width / 2, cy: height / 2, bodyX: 0,
          screenX: box.left + box.width / 2, screenY: box.top + box.height / 2,
          radius: Math.min(parseFloat(css.borderTopLeftRadius) || 0, height / 2),
          unit: Math.min(height, 80) / DESIGN_HEIGHT, surface,
          color: surface.map((c,i) => c + (fill[i] - c) * fill[3]),
          bevel: 9, shadow: 0, shadowSoftness: 18, shadowOffset: 0,
          edgeClear: .18, cursorLight: view.button, pointerLight: view.button,
          refraction: seek ? seekOptics(css, width, height, volume) : boardOptics(grid, css, box, width, height)
        };
      }
      const depth = spring.x;
      return { ...base, hx: base.cx - depth * 1.6, hy: base.cy - depth * .9,
        strength: .46 + depth * .24, radius: Math.min(base.radius, base.cy - depth * .9) };
    },
    drawn() { canvas.hidden = false; if (card) host.dataset.lensReady = ''; onReady(); },
    lost() { canvas.hidden = true; if (card) delete host.dataset.lensReady; }
  };
  const events = new AbortController();
  if (card) {
    let timer;
    const settled = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 120);
    };
    for (let node = host.parentElement; node; node = node.parentElement) {
      if (!/(auto|scroll)/.test(getComputedStyle(node).overflowY)) continue;
      node.addEventListener('scroll', settled, { passive: true, signal: events.signal });
    }
    events.signal.addEventListener('abort', () => clearTimeout(timer));
  }
  if (view.button) {
    const on = (name, fn) => host.addEventListener(name, fn, { signal: events.signal, passive: true });
    on('pointerenter', e => { hover = e.pointerType !== 'touch'; refresh(); });
    on('pointerdown', () => { pressed = true; refresh(); });
    on('pointerleave', () => { hover = pressed = false; engine.wake(); });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) {
      on(name, () => { pressed = false; engine.wake(); });
    }
    on('transitionend', e => { if (e.target === host && e.propertyName === 'background-color') refresh(); });
  }
  const state = new MutationObserver(refresh);
  state.observe(host, { attributes: true, attributeFilter: ['class', 'disabled', 'aria-pressed'] });
  if (floating) state.observe(host.parentElement, { attributes: true, attributeFilter: ['style'] });
  if (!mounted.size) theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
  mounted.set(host, { refresh, show(visible) {
    view.visible = visible;
    if (visible) refresh();
    else hover = pressed = false;
  } });
  resize.observe(host);
  visibility.observe(host);
  engine.add(view);
  return () => {
    if (card) delete host.dataset.lensReady;
    events.abort();
    state.disconnect();
    resize.unobserve(host);
    visibility.unobserve(host);
    mounted.delete(host);
    if (!mounted.size) theme.disconnect();
    engine.remove(view);
  };
}
