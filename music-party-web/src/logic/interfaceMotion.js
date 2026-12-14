// Animate the existing node so input selection, focus and scroll survive a view change.
const running = new WeakMap();

export function disableLeavingPanel(overlay) {
  overlay.firstElementChild.inert = true;
}

function play(element, frames, duration) {
  running.get(element)?.cancel();
  const easing = getComputedStyle(element).getPropertyValue('--mp-settle').trim() || 'ease-out';
  running.set(element, element.animate(frames, { duration, easing }));
}

export const vChange = {
  updated(element, { value, oldValue, modifiers }) {
    if (Object.is(value, oldValue) || !element.getClientRects().length) return;
    if (modifiers.fade) {
      play(element, [{ opacity: .4 }, { opacity: 1 }], 190);
      return;
    }
    const start = modifiers.readout ? '0 3px' : '9px 0';
    play(element, [{ opacity: .48, translate: start }, { opacity: 1, translate: '0 0' }],
      modifiers.readout ? 175 : 235);
  }
};

// The native click covers short taps and keyboard activation, including teleported dialogs.
export function acknowledgeAction(event) {
  const control = event.target.closest?.('button, a[href], summary, [role="button"], [role="tab"], select, input[type="checkbox"], input[type="radio"]');
  if (!control || control.matches(':disabled, [aria-disabled="true"], #tutorial-chat, #tutorial-like')) return;
  if (control.closest('.account-period, .account-tabs')) return;
  const depth = control.offsetWidth > 140 ? .988 : .95;
  play(control, [{ scale: String(depth) }, { scale: '1' }], 180);
}
