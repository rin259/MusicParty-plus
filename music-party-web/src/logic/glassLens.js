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

// Distort the composited pixels behind the WebGL material. The map describes
// the bevel, never the scene. It changes only when the glass changes size.
let nextId = 0;
function liveOptics(host) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const id = `mp-bend-${++nextId}`;
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feImage width="100%" height="100%" preserveAspectRatio="none" result="map"/>
    <feDisplacementMap in="SourceGraphic" in2="map" xChannelSelector="R" yChannelSelector="G"/>
  </filter>`;
  document.body.appendChild(svg);
  const image = svg.querySelector('feImage');
  const displacement = svg.querySelector('feDisplacementMap');
  let size;
  return {
    update(w, h, radius) {
      const key = `${w}:${h}:${radius}`;
      if (size === key) return;
      size = key;
      const map = document.createElement('canvas');
      map.width = w;
      map.height = h;
      const ctx = map.getContext('2d');
      const pixels = ctx.createImageData(w, h);
      const depth = Math.min(12, w / 2, h / 2);
      const r = Math.min(radius, w / 2, h / 2);
      // Signed distance to a rounded rectangle. Sample towards the interior
      // along the local normal, tapering to zero in the flat centre.
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x + .5 - w / 2, dy = y + .5 - h / 2;
          const u = Math.abs(dx) - w / 2 + r, v = Math.abs(dy) - h / 2 + r;
          const corner = u > 0 && v > 0;
          const length = corner ? Math.hypot(u, v) : Math.max(u, v);
          const t = Math.max(0, 1 - (r - length) / depth);
          const bend = 127 * t * t;
          const i = (y * w + x) * 4;
          pixels.data[i] = 128 - Math.sign(dx) * bend * (corner ? u / length : Number(u >= v));
          pixels.data[i + 1] = 128 - Math.sign(dy) * bend * (corner ? v / length : Number(v > u));
          pixels.data[i + 3] = 255;
        }
      }
      ctx.putImageData(pixels, 0, 0);
      displacement.setAttribute('scale', String(depth * .92));
      image.setAttribute('width', String(w));
      image.setAttribute('height', String(h));
      image.setAttribute('href', map.toDataURL());
      host.style.setProperty('--mp-bend', `url(#${id})`);
    },
    remove() { svg.remove(); host.style.removeProperty('--mp-bend'); }
  };
}

export function mountLens(host, canvas, { seek, card, cue } = {}, onReady) {
  const engine = getGlassEngine();
  const ctx = engine && canvas.getContext('2d');
  if (!ctx) return;
  const optics = liveOptics(host);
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
        const tint = host.matches('.source-cue, .unread-cue') ? '--accent' : view.button ? '--surface-strong' : '--surface-1';
        const radius = css.borderTopLeftRadius.endsWith('%') ? Math.min(width, height) / 2 : Math.min(parseFloat(css.borderTopLeftRadius) || 0, height / 2);
        optics.update(width, height, radius);
        base = {
          left: -host.clientLeft, top: -host.clientTop, width, height,
          cx: width / 2, cy: height / 2, bodyX: 0,
          screenX: box.left + box.width / 2, screenY: box.top + box.height / 2,
          radius,
          unit: Math.min(height, 80) / DESIGN_HEIGHT, surface,
          color: engine.resolveColor(`rgb(${css.getPropertyValue(tint)})`).slice(0, 3),
          bevel: 9, shadow: 0, shadowSoftness: 18, shadowOffset: 0,
          edgeClear: .18, cursorLight: view.button, pointerLight: view.button,
        };
      }
      const depth = spring.x;
      return { ...base, hx: base.cx - depth * 1.6, hy: base.cy - depth * .9,
        strength: .46 + depth * .24, radius: Math.min(base.radius, base.cy - depth * .9) };
    },
    drawn() { canvas.hidden = false; host.dataset.lensReady = ''; onReady(); },
    lost() { canvas.hidden = true; delete host.dataset.lensReady; }
  };
  const events = new AbortController();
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
    delete host.dataset.lensReady;
    optics.remove();
    events.abort();
    state.disconnect();
    resize.unobserve(host);
    visibility.unobserve(host);
    mounted.delete(host);
    if (!mounted.size) theme.disconnect();
    engine.remove(view);
  };
}
