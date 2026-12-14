// Keep the latest sample while a transient lens is loading its WebGL chunk.
const signals = new WeakMap();
export function driveLens(host, force = 0, x = .5, y = .5) {
  if (!host) return;
  const signal = signals.get(host) || {};
  signal.sample = [force, x, y];
  signals.set(host, signal);
  signal.apply?.(...signal.sample);
}

export function bindLens(host, apply) {
  const signal = signals.get(host) || {};
  signal.apply = apply;
  signals.set(host, signal);
  if (signal.sample) apply(...signal.sample);
  return () => signals.delete(host);
}

export function contact(host, event, force, lens = host) {
  const box = host.getBoundingClientRect();
  const unit = n => Math.min(1, Math.max(0, n));
  driveLens(lens, force, unit((event.clientX - box.left) / box.width), unit((event.clientY - box.top) / box.height));
}

// A short-lived, direction-aware impulse. Keep hit boxes and slider values fixed.
export function dragMotion() {
  let previous, timer, target, glass;
  function reset() {
    clearTimeout(timer);
    previous = null;
    target?.style.removeProperty('--drag-shape');
    driveLens(glass);
    target = glass = null;
  }
  function sample(event, element, lens = element, volume = false) {
    const { clientX: x, clientY: y, timeStamp: at } = event;
    const last = previous;
    previous = { x, y, at };
    if (!last || !element) return;
    const dx = x - last.x, dy = lens === element ? 0 : y - last.y;
    const distance = Math.hypot(dx, dy);
    if (!distance) return;
    const nx = dx / distance, ny = dy / distance;
    const speed = distance / Math.max(8, at - last.at);
    const turn = volume && dx * last.dx < 0 && at - last.at < 100;
    previous.dx = dx;
    const force = Math.min(1, speed / (volume ? 1.2 : 2.2) + (turn ? .35 : 0));
    const stretch = force * (element === lens ? .21 : .13);
    // Rotated principal axes without rotating the icon, even on a reversal.
    const a = 1 + stretch * (1.5 * nx * nx - .5);
    const d = 1 + stretch * (1.5 * ny * ny - .5);
    const b = 1.5 * stretch * nx * ny;
    target = element;
    glass = lens;
    target.style.setProperty('--drag-shape', `matrix(${a},${b},${b},${d},${-nx * stretch * 9},${-ny * stretch * 9})`);
    driveLens(glass, force, .5 + nx * .36, .5 + ny * .36);
    clearTimeout(timer);
    timer = setTimeout(reset, 85);
  }
  return { sample, reset };
}
