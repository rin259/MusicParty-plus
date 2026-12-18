import test from 'node:test';
import assert from 'node:assert/strict';
import { effectScope, nextTick, reactive, ref } from 'vue';
import { normalizeWallpaperSettings } from '../logic/wallpaper.js';
import {
    HIDE_DELAY_MS,
    MOBILE_UA_REVEAL_SETTLE_MS,
    POST_UP_CLICK_GUARD_MS,
    TOUCH_IDLE_LEAVE_MS,
    useWallpaperEdges
} from './useWallpaperEdges.js';

function createFakeClock() {
    let time = 1000;
    let nextId = 1;
    const queue = new Map();

    const setTimeout = (fn, ms = 0) => {
        const id = nextId++;
        queue.set(id, { at: time + Math.max(0, ms), fn });
        return id;
    };
    const clearTimeout = (id) => {
        queue.delete(id);
    };
    const advance = (ms) => {
        const target = time + ms;
        while (true) {
            let earliestId = null;
            let earliest = null;
            for (const [id, entry] of queue.entries()) {
                if (entry.at <= target && (!earliest || entry.at < earliest.at)) {
                    earliestId = id;
                    earliest = entry;
                }
            }
            if (!earliest) break;
            queue.delete(earliestId);
            time = earliest.at;
            earliest.fn();
        }
        time = target;
    };

    return { now: () => time, setTimeout, clearTimeout, advance };
}

function createTargetBus() {
    const listeners = new Map();
    return {
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
            listeners.get(type)?.delete(fn);
        },
        dispatch(type, event) {
            for (const fn of [...(listeners.get(type) || [])]) {
                fn(event);
            }
        }
    };
}

function makePanel(rect, { focused = false } = {}) {
    const children = new Set();
    let isFocused = focused;
    const panel = {
        getBoundingClientRect: () => rect,
        contains: (node) => node === panel || children.has(node),
        querySelector: (selector) => (isFocused && selector ? {} : null),
        setFocused: (v) => { isFocused = v; },
        addChild(node) { children.add(node); return node; }
    };
    return panel;
}

function makeTarget({ closestMatch = null } = {}) {
    return {
        closest: (selector) => (closestMatch && selector.includes(closestMatch) ? {} : null)
    };
}

function makeEvent(target, extra = {}) {
    const ev = {
        target,
        defaultPrevented: false,
        stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        ...extra
    };
    return ev;
}

function makeClickEvent(target) {
    return makeEvent(target);
}

function setupHarness({ width = 400, height = 800, isPortrait = true, isMobileUa = true, disabledEdges = [] } = {}) {
    const clock = createFakeClock();
    const winBus = createTargetBus();
    const layoutBus = createTargetBus();
    let openDialog = false;
    let externalModal = false;
    const externalModalNode = { id: 'external-modal' };

    const layoutEl = {
        ...layoutBus,
        contains: (node) => node !== externalModalNode,
        getBoundingClientRect: () => ({ top: 0, left: 0, right: width, bottom: height, width, height }),
        querySelector: (selector) => (openDialog && selector.includes('dialog[open]') ? {} : null)
    };
    const mockDocument = {
        querySelectorAll: () => (externalModal ? [externalModalNode] : [])
    };

    const topPanel = makePanel({ top: 0, left: 0, right: width, bottom: 68, width, height: 68 });
    const rightPanel = makePanel({ top: 0, left: width - 280, right: width, bottom: height, width: 280, height });
    const leftPanel = makePanel({ top: 0, left: 0, right: 256, bottom: height, width: 256, height });
    const bottomPanel = makePanel({ top: height - 96, left: 0, right: width, bottom: height, width, height: 96 });

    const wallpaper = reactive({
        active: true,
        settings: normalizeWallpaperSettings()
    });
    const layout = ref(layoutEl);
    const panels = {
        top: ref(topPanel),
        right: ref(rightPanel),
        bottom: ref(bottomPanel),
        left: ref(leftPanel)
    };
    const portraitRef = ref(isPortrait);
    const mobileUaRef = ref(isMobileUa);
    const disabledRef = ref(disabledEdges);
    const menuOpenRef = ref(false);
    const suspendedRef = ref(false);

    const scope = effectScope();
    const api = scope.run(() => useWallpaperEdges(wallpaper, layout, panels, {
        disabledEdges: disabledRef,
        isPortrait: portraitRef,
        isMobileUa: mobileUaRef,
        pauseAutoLeave: menuOpenRef,
        suspended: suspendedRef,
        now: clock.now,
        setTimeout: clock.setTimeout,
        clearTimeout: clock.clearTimeout,
        windowTarget: winBus,
        document: mockDocument
    }));

    return {
        clock,
        winBus,
        layoutBus,
        wallpaper,
        panels: { top: topPanel, right: rightPanel, bottom: bottomPanel, left: leftPanel },
        portraitRef,
        mobileUaRef,
        disabledRef,
        menuOpenRef,
        suspendedRef,
        setOpenDialog: (v) => { openDialog = v; },
        setExternalModal: (v) => { externalModal = v; },
        api,
        dispose: () => scope.stop()
    };
}

test('top-right touch tap opens only top bar, blocks click-through, and debounces rapid bounce', () => {
    const h = setupHarness({ width: 400, height: 800, isPortrait: true, isMobileUa: true });
    const stageTarget = makeTarget();
    const moreBtn = h.panels.top.addChild(makeTarget());

    // Tap 1 in top-right corner (x=392, y=10)
    h.api.handlePointerDown({ pointerType: 'touch', pointerId: 1, clientX: 392, clientY: 10, target: stageTarget });
    assert.equal(h.api.shown.top, true);
    assert.equal(h.api.shown.right, false, 'right sidebar must not open when top-right corner is tapped');
    assert.equal(h.api.settling.top, true, 'newly revealed top bar must be settling during tap');

    // Finger lifts at +60ms and synthesized click fires at +70ms -> must be suppressed
    h.clock.advance(60);
    h.winBus.dispatch('pointerup', { pointerType: 'touch', pointerId: 1 });
    h.clock.advance(10);
    const ghostClick = makeClickEvent(moreBtn);
    h.api.handleClickCapture(ghostClick);
    assert.equal(ghostClick.defaultPrevented, true, 'same-tap click must be suppressed');
    assert.equal(h.api.settling.top, true, 'mobile UA debounce must still hold settling until 300ms');

    // Rapid accidental double-tap at +150ms (total 220ms < 300ms) while top is still settling
    h.clock.advance(150);
    h.api.handlePointerDown({ pointerType: 'touch', pointerId: 2, clientX: 392, clientY: 10, target: stageTarget });
    assert.equal(h.api.shown.top, true, 'bounce tap must keep top bar open instead of dismissing it');
    assert.equal(h.api.shown.right, false);
    h.winBus.dispatch('pointerup', { pointerType: 'touch', pointerId: 2 });

    // Advance past MOBILE_UA_REVEAL_SETTLE_MS -> settling clears
    h.clock.advance(MOBILE_UA_REVEAL_SETTLE_MS);
    assert.equal(h.api.settling.top, false);

    // Deliberate Tap 2 on #tutorial-more inside topPanel (still at x=392 within right band!)
    h.api.handlePointerDown({ pointerType: 'touch', pointerId: 3, clientX: 392, clientY: 20, target: moreBtn });
    assert.equal(h.api.shown.top, true);
    assert.equal(h.api.shown.right, false, 'tapping button inside open topPanel must not trigger rightPanel');
    const realClick = makeClickEvent(moreBtn);
    h.api.handleClickCapture(realClick);
    assert.equal(realClick.defaultPrevented, false, 'second deliberate tap must pass through to open menu');

    h.dispose();
});

test('taps inside an open dialog or its backdrop never open sidebars underneath', () => {
    const h = setupHarness({ width: 400, height: 800, isPortrait: true });
    const dialogTarget = makeTarget({ closestMatch: 'dialog[open]' });
    h.setOpenDialog(true);

    h.api.handlePointerDown({ pointerType: 'touch', pointerId: 1, clientX: 392, clientY: 300, target: dialogTarget });
    assert.equal(h.api.shown.right, false);
    assert.equal(h.api.shown.left, false);
    assert.equal(h.api.shown.top, false);

    h.dispose();
});

test('portrait mode prevents opening another sidebar while one is open and immediately closes on outside tap', () => {
    const h = setupHarness({ width: 400, height: 800, isPortrait: true });
    const stageTarget = makeTarget();

    // Open right sidebar at mid-height right edge
    h.api.handlePointerDown({ pointerType: 'touch', pointerId: 1, clientX: 392, clientY: 400, target: stageTarget });
    h.winBus.dispatch('pointerup', { pointerType: 'touch', pointerId: 1 });
    h.clock.advance(MOBILE_UA_REVEAL_SETTLE_MS + POST_UP_CLICK_GUARD_MS);
    assert.equal(h.api.shown.right, true);
    assert.equal(h.api.settling.right, false);

    // Tap top edge while right sidebar is open -> must immediately close right and NOT open top
    h.api.handlePointerDown({ pointerType: 'touch', pointerId: 2, clientX: 200, clientY: 8, target: stageTarget });
    assert.equal(h.api.shown.right, false, 'tapping outside in portrait must close right sidebar immediately');
    assert.equal(h.api.shown.top, false, 'portrait mode must not open top bar while dismissing right sidebar');
    const click = makeClickEvent(stageTarget);
    h.api.handleClickCapture(click);
    assert.equal(click.defaultPrevented, true, 'dismiss tap must not penetrate to stage controls');

    h.dispose();
});

test('touch inactivity triggers auto-leave like desktop mouse leave and resets on panel scroll/activity', async () => {
    const h = setupHarness({ width: 400, height: 800, isPortrait: true });
    const stageTarget = makeTarget();
    const queueRow = h.panels.right.addChild(makeTarget());

    // Open right sidebar via touch
    h.api.handlePointerDown({ pointerType: 'touch', pointerId: 1, clientX: 392, clientY: 400, target: stageTarget });
    h.winBus.dispatch('pointerup', { pointerType: 'touch', pointerId: 1 });
    assert.equal(h.api.shown.right, true);

    // Scroll inside rightPanel at +2500ms -> resets idle timer
    h.clock.advance(2500);
    assert.equal(h.api.shown.right, true);
    h.layoutBus.dispatch('scroll', { target: queueRow });

    // Still open 2500ms after scroll (total 5000ms)
    h.clock.advance(2500);
    assert.equal(h.api.shown.right, true);

    // After full TOUCH_IDLE_LEAVE_MS + HIDE_DELAY_MS of inactivity -> retracts automatically
    h.clock.advance(TOUCH_IDLE_LEAVE_MS - 2500 + HIDE_DELAY_MS);
    assert.equal(h.api.shown.right, false, 'sidebar must auto-retract after inactivity');

    // Pause while menu is open, resume when closed
    h.api.handlePointerDown({ pointerType: 'touch', pointerId: 2, clientX: 200, clientY: 8, target: stageTarget });
    h.winBus.dispatch('pointerup', { pointerType: 'touch', pointerId: 2 });
    h.menuOpenRef.value = true;
    await nextTick();
    h.clock.advance(TOUCH_IDLE_LEAVE_MS + HIDE_DELAY_MS + 1000);
    assert.equal(h.api.shown.top, true, 'auto-leave must pause while menu is open');
    h.menuOpenRef.value = false;
    await nextTick();
    h.clock.advance(TOUCH_IDLE_LEAVE_MS + HIDE_DELAY_MS);
    assert.equal(h.api.shown.top, false, 'auto-leave must resume after menu closes');

    h.dispose();
});

test('hover-capable pen aligns with mouse hover and allows immediate press-to-click', () => {
    const h = setupHarness({ width: 1024, height: 768, isPortrait: false, isMobileUa: false });
    const stageTarget = makeTarget();
    const moreBtn = h.panels.top.addChild(makeTarget());

    // Hover pen over top-right corner without touching glass (buttons=0, pressure=0)
    h.api.handlePointerMove({ pointerType: 'pen', pointerId: 10, buttons: 0, pressure: 0, clientX: 1018, clientY: 8, target: stageTarget });
    assert.equal(h.api.shown.top, true, 'hovering pen at top-right opens top bar');
    assert.equal(h.api.shown.right, false, 'top priority still beats right on hover pen');
    assert.equal(h.api.settling.top, false, 'hover reveal must not lock button clicks');

    // Press pen down on #tutorial-more -> clicks immediately without suppression
    h.api.handlePointerDown({ pointerType: 'pen', pointerId: 10, buttons: 1, pressure: 0.5, clientX: 1000, clientY: 20, target: moreBtn });
    const click = makeClickEvent(moreBtn);
    h.api.handleClickCapture(click);
    assert.equal(click.defaultPrevented, false);

    // Lift pen out of hover range -> pointerleave retracts after HIDE_DELAY_MS
    h.winBus.dispatch('pointerup', { pointerType: 'pen', pointerId: 10 });
    h.api.leave({ pointerType: 'pen' });
    h.clock.advance(HIDE_DELAY_MS);
    assert.equal(h.api.shown.top, false);

    h.dispose();
});

test('non-hover pen behaves like touch (single-layer reveal, ignores immediate pointerleave, auto-leaves)', () => {
    const h = setupHarness({ width: 800, height: 1200, isPortrait: true, isMobileUa: true });
    const stageTarget = makeTarget();
    const moreBtn = h.panels.top.addChild(makeTarget());

    // Non-hover pen never emits hover pointermove -> straight to pointerdown
    h.api.handlePointerDown({ pointerType: 'pen', pointerId: 20, buttons: 1, pressure: 0.4, clientX: 792, clientY: 8, target: stageTarget });
    assert.equal(h.api.shown.top, true);
    assert.equal(h.api.shown.right, false);
    assert.equal(h.api.settling.top, true);

    // Tip lifts and immediately emits pointerleave -> panel must stay open!
    h.clock.advance(50);
    h.winBus.dispatch('pointerup', { pointerType: 'pen', pointerId: 20 });
    h.api.leave({ pointerType: 'pen' });
    const ghostClick = makeClickEvent(moreBtn);
    h.api.handleClickCapture(ghostClick);
    assert.equal(ghostClick.defaultPrevented, true, 'non-hover pen first tap must not click through');

    h.clock.advance(HIDE_DELAY_MS + 100);
    assert.equal(h.api.shown.top, true, 'non-hover pen panel must not vanish immediately on tip-lift pointerleave');

    // Auto-leaves after inactivity
    h.clock.advance(TOUCH_IDLE_LEAVE_MS + HIDE_DELAY_MS);
    assert.equal(h.api.shown.top, false);

    h.dispose();
});

test('dismissing open top bar onto an interactive slider blocks pre-click events and preserves the immediate next tap', () => {
    const h = setupHarness({ width: 400, height: 800, isPortrait: true, isMobileUa: true });
    const stageTarget = makeTarget();
    const sliderTarget = makeTarget({ closestMatch: 'data-bedside-interactive' });

    // Open top bar
    h.api.handlePointerDown(makeEvent(stageTarget, { pointerType: 'touch', pointerId: 1, clientX: 200, clientY: 8 }));
    h.winBus.dispatch('pointerup', { pointerType: 'touch', pointerId: 1 });
    h.clock.advance(MOBILE_UA_REVEAL_SETTLE_MS + POST_UP_CLICK_GUARD_MS);
    assert.equal(h.api.shown.top, true);

    // Tap 1 on volume slider outside top bar -> dismisses top bar and blocks pointerdown/touchstart/touchmove/touchend/mousedown/click
    const down1 = makeEvent(sliderTarget, { pointerType: 'touch', pointerId: 2, clientX: 120, clientY: 620 });
    h.api.handlePointerDown(down1);
    assert.equal(h.api.shown.top, false, 'first tap on slider must dismiss top bar');
    assert.equal(down1.defaultPrevented, true, 'dismiss pointerdown must preventDefault');
    assert.equal(down1.stopped, true, 'dismiss pointerdown must stopPropagation');

    const touchStart1 = makeEvent(sliderTarget);
    h.layoutBus.dispatch('touchstart', touchStart1);
    assert.equal(touchStart1.defaultPrevented, true, 'dismiss touchstart must be blocked before native range updates');
    assert.equal(touchStart1.stopped, true);

    const touchMove1 = makeEvent(sliderTarget);
    h.layoutBus.dispatch('touchmove', touchMove1);
    assert.equal(touchMove1.defaultPrevented, true, 'dismiss touchmove must be blocked');
    assert.equal(touchMove1.stopped, true);

    h.winBus.dispatch('pointerup', { pointerType: 'touch', pointerId: 2 });
    const touchEnd1 = makeEvent(sliderTarget);
    h.layoutBus.dispatch('touchend', touchEnd1);
    assert.equal(touchEnd1.defaultPrevented, true, 'dismiss touchend must be blocked');
    assert.equal(touchEnd1.stopped, true);

    const mouseDown1 = makeEvent(sliderTarget);
    h.layoutBus.dispatch('mousedown', mouseDown1);
    assert.equal(mouseDown1.defaultPrevented, true, 'dismiss mousedown must be blocked');
    assert.equal(mouseDown1.stopped, true);

    const click1 = makeEvent(sliderTarget);
    h.api.handleClickCapture(click1);
    assert.equal(click1.defaultPrevented, true, 'dismiss click must be blocked');
    assert.equal(click1.stopped, true);

    // Tap 2 arrives immediately (+30ms, still inside POST_UP_CLICK_GUARD_MS) -> must pass through untouched!
    h.clock.advance(30);
    const down2 = makeEvent(sliderTarget, { pointerType: 'touch', pointerId: 3, clientX: 120, clientY: 620 });
    h.api.handlePointerDown(down2);
    assert.equal(down2.defaultPrevented, false, 'second independent tap pointerdown must pass through');
    assert.equal(down2.stopped, false);

    const touchStart2 = makeEvent(sliderTarget);
    h.layoutBus.dispatch('touchstart', touchStart2);
    assert.equal(touchStart2.defaultPrevented, false, 'second independent tap touchstart must pass through');
    assert.equal(touchStart2.stopped, false);

    const mouseDown2 = makeEvent(sliderTarget);
    h.layoutBus.dispatch('mousedown', mouseDown2);
    assert.equal(mouseDown2.defaultPrevented, false, 'second independent tap mousedown must pass through');
    assert.equal(mouseDown2.stopped, false);

    const click2 = makeEvent(sliderTarget);
    h.api.handleClickCapture(click2);
    assert.equal(click2.defaultPrevented, false, 'second independent tap click must pass through');
    assert.equal(click2.stopped, false);

    h.dispose();
});

test('mouse portrait dismiss blocks pre-click input and mouse drag across edges does not wake sidebars', () => {
    const h = setupHarness({ width: 400, height: 800, isPortrait: true, isMobileUa: false });
    const stageTarget = makeTarget();
    const sliderTarget = makeTarget({ closestMatch: 'data-bedside-interactive' });

    // Hover top edge with mouse to reveal top bar
    h.api.handlePointerMove({ pointerType: 'mouse', buttons: 0, clientX: 200, clientY: 8, target: stageTarget });
    assert.equal(h.api.shown.top, true);

    // Click outside on slider in portrait -> dismisses top bar and consumes pointerdown + mousedown + click
    const down1 = makeEvent(sliderTarget, { pointerType: 'mouse', pointerId: 1, clientX: 120, clientY: 620 });
    h.api.handlePointerDown(down1);
    assert.equal(h.api.shown.top, false);
    assert.equal(down1.defaultPrevented, true);
    assert.equal(down1.stopped, true);

    const mouseDown1 = makeEvent(sliderTarget);
    h.layoutBus.dispatch('mousedown', mouseDown1);
    assert.equal(mouseDown1.defaultPrevented, true);

    h.winBus.dispatch('pointerup', { pointerType: 'mouse', pointerId: 1 });
    const click1 = makeEvent(sliderTarget);
    h.api.handleClickCapture(click1);
    assert.equal(click1.defaultPrevented, true);

    // Next mouse drag across left edge (buttons=1) must NOT wake left sidebar
    const down2 = makeEvent(sliderTarget, { pointerType: 'mouse', pointerId: 2, clientX: 120, clientY: 620 });
    h.api.handlePointerDown(down2);
    assert.equal(down2.defaultPrevented, false);
    h.api.handlePointerMove({ pointerType: 'mouse', buttons: 1, clientX: 4, clientY: 620, target: sliderTarget });
    assert.equal(h.api.shown.left, false, 'dragging with mouse button held must not wake left sidebar');

    h.dispose();
});

test('suspended mode (fullscreen drawers) hides open edges, blocks touch/mouse/pen triggers on all 4 edges, and resumes on close', () => {
    const h = setupHarness({ width: 400, height: 800, isPortrait: true, isMobileUa: true });
    const stageTarget = makeTarget();
    const drawerCloseBtn = makeTarget();

    // Open top bar first
    h.api.handlePointerDown(makeEvent(stageTarget, { pointerType: 'touch', pointerId: 1, clientX: 200, clientY: 8 }));
    h.winBus.dispatch('pointerup', { pointerType: 'touch', pointerId: 1 });
    assert.equal(h.api.shown.top, true);

    // Open fullscreen drawer -> suspended turns true synchronously and hides top bar
    h.suspendedRef.value = true;
    assert.equal(h.api.shown.top, false, 'entering suspended state must immediately hide open edges');

    // Touch taps on all 4 edges + top-right close button must wake nothing and must not be prevented
    for (const [x, y] of [[390, 10], [200, 8], [392, 400], [8, 400], [200, 792]]) {
        const down = makeEvent(drawerCloseBtn, { pointerType: 'touch', pointerId: 10, clientX: x, clientY: y });
        h.api.handlePointerDown(down);
        assert.equal(down.defaultPrevented, false, 'suspended drawer taps must not be intercepted');
        assert.equal(h.api.shown.top, false);
        assert.equal(h.api.shown.right, false);
        assert.equal(h.api.shown.bottom, false);
        assert.equal(h.api.shown.left, false);
    }

    // Mouse and stylus hover on all 4 edges must wake nothing
    for (const pointerType of ['mouse', 'pen']) {
        for (const [x, y] of [[390, 10], [200, 8], [392, 400], [8, 400], [200, 792]]) {
            h.api.handlePointerMove({ pointerType, pointerId: 11, buttons: 0, pressure: 0, clientX: x, clientY: y, target: drawerCloseBtn });
            assert.equal(h.api.shown.top, false);
            assert.equal(h.api.shown.right, false);
            assert.equal(h.api.shown.bottom, false);
            assert.equal(h.api.shown.left, false);
        }
    }

    // Close drawer -> edge triggers resume
    h.suspendedRef.value = false;
    h.api.handlePointerDown(makeEvent(stageTarget, { pointerType: 'touch', pointerId: 12, clientX: 200, clientY: 8 }));
    assert.equal(h.api.shown.top, true, 'top edge must resume after drawer closes');

    h.dispose();
});

test('external modals suspend edge triggers and resume once closed', () => {
    const h = setupHarness({ width: 1024, height: 768, isPortrait: false, isMobileUa: false });
    const stageTarget = makeTarget();

    h.setExternalModal(true);
    h.api.handlePointerMove({ pointerType: 'mouse', buttons: 0, clientX: 500, clientY: 6, target: stageTarget });
    h.api.handlePointerDown(makeEvent(stageTarget, { pointerType: 'touch', pointerId: 1, clientX: 500, clientY: 6 }));
    assert.equal(h.api.shown.top, false, 'external modal must suspend edge triggers');

    h.setExternalModal(false);
    h.clock.advance(600);
    h.api.handlePointerMove({ pointerType: 'mouse', buttons: 0, clientX: 500, clientY: 6, target: stageTarget });
    assert.equal(h.api.shown.top, true, 'edge triggers must resume once external modal closes');

    h.dispose();
});
