import { getCurrentInstance, onBeforeUnmount, onScopeDispose, reactive, unref, watch } from 'vue';
import { pickWallpaperEdge, WALLPAPER_EDGES } from '../logic/wallpaper.js';

export const HIDE_DELAY_MS = 550;
export const TOUCH_IDLE_LEAVE_MS = 3500;
export const REVEAL_SETTLE_MS = 240;
export const MOBILE_UA_REVEAL_SETTLE_MS = 300;
export const POST_UP_CLICK_GUARD_MS = 120;
export const SYNTHETIC_MOUSE_IGNORE_MS = 500;
export const PEN_UP_HOVER_GUARD_MS = 60;
export const SETTLE_FALLBACK_MS = 1200;

export function useWallpaperEdges(wallpaper, layout, panels, options = {}) {
    const shown = reactive({ top: false, right: false, bottom: false, left: false });
    const settling = reactive({ top: false, right: false, bottom: false, left: false });
    const timers = new Map();
    const settleTimers = new Map();
    const settleState = new Map();
    const hovered = new Set();
    const activePointerIds = new Set();

    let directMode = false;
    let penHoverActive = false;
    let lastTouchAt = -Infinity;
    let lastPenUpAt = -Infinity;
    let idleLeaveTimer = null;
    let suppressedGesture = {
        active: false,
        pointerId: null,
        pointerType: null,
        released: false,
        until: 0
    };

    const ignoreSelector = options.ignoreSelector ?? '[data-bedside-interactive]';
    const dialogSelector = options.dialogSelector ?? 'dialog[open]';
    const now = options.now ?? (() => Date.now());
    const schedule = options.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
    const unschedule = options.clearTimeout ?? ((id) => globalThis.clearTimeout(id));
    const windowTarget = options.windowTarget !== undefined
        ? options.windowTarget
        : (typeof window !== 'undefined' ? window : null);
    const docTarget = options.document !== undefined
        ? options.document
        : (typeof document !== 'undefined' ? document : null);

    function getDisabledSet() {
        const raw = unref(options.disabledEdges);
        if (!raw) return new Set();
        return raw instanceof Set ? raw : new Set(raw);
    }

    function openEdges() {
        return WALLPAPER_EDGES.filter(edge => shown[edge]);
    }

    function panelContaining(target) {
        if (!target) return null;
        for (const edge of WALLPAPER_EDGES) {
            if (shown[edge] && panels[edge].value?.contains?.(target)) {
                return edge;
            }
        }
        return null;
    }

    function isInsideOpenDialog(target) {
        return Boolean(dialogSelector && target?.closest?.(dialogSelector));
    }

    function isInteractiveIgnored(target) {
        return Boolean(ignoreSelector && target?.closest?.(ignoreSelector));
    }

    function hasOpenDialog() {
        return Boolean(unref(options.pauseAutoLeave) || layout.value?.querySelector?.(dialogSelector));
    }

    function hasExternalModal() {
        if (!docTarget?.querySelectorAll) return false;
        const nodes = docTarget.querySelectorAll('dialog[open], [aria-modal="true"]');
        for (const node of nodes) {
            if (!layout.value?.contains?.(node)) return true;
        }
        return false;
    }

    function isSuspended() {
        return Boolean(unref(options.suspended)) || hasExternalModal();
    }

    function hasPinnedFocus(edge) {
        const panel = panels[edge].value;
        if (!panel?.querySelector) return false;
        if (directMode) {
            return Boolean(panel.querySelector('input:focus, textarea:focus, select:focus, [contenteditable="true"]:focus'));
        }
        return Boolean(panel.querySelector(':focus-visible, input:focus, textarea:focus, select:focus'));
    }

    function cancel(edge) {
        if (timers.has(edge)) {
            unschedule(timers.get(edge));
            timers.delete(edge);
        }
    }

    function clearSettling(edge) {
        if (settleTimers.has(edge)) {
            unschedule(settleTimers.get(edge));
            settleTimers.delete(edge);
        }
        settleState.delete(edge);
        settling[edge] = false;
    }

    function clearIdleLeave() {
        if (idleLeaveTimer !== null) {
            unschedule(idleLeaveTimer);
            idleLeaveTimer = null;
        }
    }

    function clearGestureSuppression() {
        suppressedGesture = {
            active: false,
            pointerId: null,
            pointerType: null,
            released: false,
            until: 0
        };
    }

    function consumeGesture(event, durationMs = 1500) {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        suppressedGesture = {
            active: true,
            pointerId: event?.pointerId ?? null,
            pointerType: event?.pointerType ?? null,
            released: false,
            until: now() + durationMs
        };
    }

    function isSuppressedActive() {
        if (!suppressedGesture.active) return false;
        if (now() > suppressedGesture.until) {
            clearGestureSuppression();
            return false;
        }
        return true;
    }

    function show(edge) {
        cancel(edge);
        shown[edge] = true;
    }

    function hideNow(edge) {
        cancel(edge);
        clearSettling(edge);
        hovered.delete(edge);
        shown[edge] = false;
        if (openEdges().length === 0) {
            clearIdleLeave();
        }
    }

    function hideAllNow() {
        clearIdleLeave();
        for (const edge of WALLPAPER_EDGES) {
            hideNow(edge);
        }
    }

    function hideLater(edge) {
        if (!shown[edge] || timers.has(edge) || hasPinnedFocus(edge)) return;
        timers.set(edge, schedule(() => {
            timers.delete(edge);
            if (!hasPinnedFocus(edge)) {
                clearSettling(edge);
                shown[edge] = false;
                if (openEdges().length === 0) {
                    clearIdleLeave();
                }
            }
        }, HIDE_DELAY_MS));
    }

    function scheduleIdleLeave() {
        clearIdleLeave();
        if (!wallpaper.active || !directMode || isSuspended()) return;
        if (hasOpenDialog() || activePointerIds.size > 0) return;
        if (openEdges().length === 0) return;
        idleLeaveTimer = schedule(() => {
            idleLeaveTimer = null;
            if (!wallpaper.active || !directMode || isSuspended()) return;
            if (hasOpenDialog() || activePointerIds.size > 0) return;
            hovered.clear();
            WALLPAPER_EDGES.forEach(hideLater);
        }, TOUCH_IDLE_LEAVE_MS);
    }

    function scheduleSettleCheck(edge) {
        if (settleTimers.has(edge)) {
            unschedule(settleTimers.get(edge));
            settleTimers.delete(edge);
        }
        const info = settleState.get(edge);
        if (!info) {
            settling[edge] = false;
            return;
        }
        if (!info.pointerReleased) {
            settleTimers.set(edge, schedule(() => {
                settleTimers.delete(edge);
                const latest = settleState.get(edge);
                if (!latest) return;
                latest.pointerReleased = true;
                settling[edge] = false;
                settleState.delete(edge);
            }, SETTLE_FALLBACK_MS));
            return;
        }
        const delay = Math.max(0, info.unlockAt - now());
        settleTimers.set(edge, schedule(() => {
            settleTimers.delete(edge);
            settling[edge] = false;
            settleState.delete(edge);
        }, delay));
    }

    function revealDirect(edge, event) {
        const pointerId = event?.pointerId ?? null;
        const settleMs = unref(options.isMobileUa) ? MOBILE_UA_REVEAL_SETTLE_MS : REVEAL_SETTLE_MS;
        const timestamp = now();
        show(edge);
        settling[edge] = true;
        settleState.set(edge, {
            pointerId,
            unlockAt: timestamp + settleMs,
            pointerReleased: pointerId == null
        });
        consumeGesture(event, 1500);
        scheduleSettleCheck(edge);
    }

    function measureDistances(clientX, clientY) {
        const rect = layout.value.getBoundingClientRect();
        return {
            rect,
            distances: {
                top: clientY - rect.top,
                right: rect.right - clientX,
                bottom: rect.bottom - clientY,
                left: clientX - rect.left
            }
        };
    }

    function findSettlingEdgeAtPoint(clientX, clientY, disabled) {
        const settlingEdges = WALLPAPER_EDGES.filter(edge => settling[edge] && !disabled.has(edge));
        if (settlingEdges.length === 0) return null;
        for (const edge of settlingEdges) {
            const box = panels[edge].value?.getBoundingClientRect?.();
            if (box && box.width > 0 && box.height > 0
                && clientX >= box.left && clientX <= box.right
                && clientY >= box.top && clientY <= box.bottom) {
                return edge;
            }
        }
        const { rect, distances } = measureDistances(clientX, clientY);
        const bandWinner = pickWallpaperEdge(distances, rect, wallpaper.settings, {
            disabledEdges: disabled,
            touchMode: true
        });
        if (bandWinner && settling[bandWinner]) return bandWinner;
        return null;
    }

    function handlePointerMove(event) {
        if (!wallpaper.active || !layout.value || isSuspended()) return;
        if (event.isPrimary === false) return;

        if (event.pointerType === 'touch') {
            if (directMode && openEdges().length > 0) {
                clearIdleLeave();
            }
            return;
        }

        if (event.pointerType === 'mouse' && now() - lastTouchAt < SYNTHETIC_MOUSE_IGNORE_MS) {
            return;
        }

        if (event.pointerType === 'pen') {
            const isHoveringPen = event.buttons === 0 && (event.pressure === 0 || event.pressure === undefined);
            if (!isHoveringPen) {
                if (directMode && openEdges().length > 0) clearIdleLeave();
                return;
            }
            if (activePointerIds.has(event.pointerId) || now() - lastPenUpAt < PEN_UP_HOVER_GUARD_MS) {
                return;
            }
            penHoverActive = true;
            directMode = false;
            clearIdleLeave();
        } else {
            if (event.pointerType === 'mouse' && event.buttons) {
                return;
            }
            directMode = false;
            penHoverActive = false;
            clearIdleLeave();
        }

        if (isInsideOpenDialog(event.target) || hasOpenDialog()) return;

        const disabled = getDisabledSet();
        for (const edge of disabled) hideNow(edge);

        const portrait = Boolean(unref(options.isPortrait));
        const currentlyOpen = openEdges();
        const targetPanel = panelContaining(event.target);

        if (targetPanel && !disabled.has(targetPanel)) {
            hovered.clear();
            hovered.add(targetPanel);
            show(targetPanel);
            for (const edge of WALLPAPER_EDGES) {
                if (edge !== targetPanel) hideLater(edge);
            }
            return;
        }

        if (portrait && currentlyOpen.length > 0) {
            hovered.clear();
            for (const edge of currentlyOpen) hideLater(edge);
            return;
        }

        const { rect, distances } = measureDistances(event.clientX, event.clientY);
        const winner = pickWallpaperEdge(distances, rect, wallpaper.settings, {
            disabledEdges: disabled,
            touchMode: false
        });

        hovered.clear();
        if (winner) {
            hovered.add(winner);
            show(winner);
        }
        for (const edge of WALLPAPER_EDGES) {
            if (edge !== winner) hideLater(edge);
        }
    }

    function handlePointerDown(event) {
        if (!wallpaper.active || !layout.value) return;
        if (event.isPrimary === false) return;

        const isTouch = event.pointerType === 'touch';
        const isPen = event.pointerType === 'pen';
        const isMouse = event.pointerType === 'mouse';

        if (isTouch) {
            lastTouchAt = now();
        }

        if (isSuspended()) return;

        if (isMouse && now() - lastTouchAt < SYNTHETIC_MOUSE_IGNORE_MS) {
            if (isSuppressedActive()) {
                event.preventDefault?.();
                event.stopPropagation?.();
            }
            return;
        }

        if (isTouch || isPen) {
            activePointerIds.add(event.pointerId);
        }

        if (isInsideOpenDialog(event.target) || hasOpenDialog()) {
            clearGestureSuppression();
            if (isTouch || isPen) clearIdleLeave();
            return;
        }

        const disabled = getDisabledSet();
        for (const edge of disabled) hideNow(edge);

        const portrait = Boolean(unref(options.isPortrait));
        const currentlyOpen = openEdges();
        const targetPanel = panelContaining(event.target);

        if ((isTouch || isPen) && findSettlingEdgeAtPoint(event.clientX, event.clientY, disabled)) {
            directMode = true;
            consumeGesture(event, 300);
            clearIdleLeave();
            return;
        }

        if (isMouse || (isPen && penHoverActive)) {
            if (targetPanel && !disabled.has(targetPanel)) {
                clearGestureSuppression();
                return;
            }
            if (portrait && currentlyOpen.length > 0) {
                for (const edge of currentlyOpen) hideNow(edge);
                hovered.clear();
                consumeGesture(event, 1500);
                return;
            }
            if (isMouse) {
                clearGestureSuppression();
                return;
            }
        }

        directMode = true;
        penHoverActive = false;
        clearIdleLeave();

        // Case 1: Tapping inside an already-open & settled panel -> normal interaction, no competing edges.
        if (targetPanel && !disabled.has(targetPanel)) {
            clearGestureSuppression();
            hovered.clear();
            hovered.add(targetPanel);
            show(targetPanel);
            return;
        }

        // Case 2: At least one panel is already open, tap landed outside it.
        if (currentlyOpen.length > 0) {
            if (portrait) {
                for (const edge of currentlyOpen) hideNow(edge);
                hovered.clear();
                consumeGesture(event, 1500);
                return;
            }

            const { rect, distances } = measureDistances(event.clientX, event.clientY);
            const winner = isInteractiveIgnored(event.target)
                ? null
                : pickWallpaperEdge(distances, rect, wallpaper.settings, {
                    disabledEdges: disabled,
                    touchMode: true
                });

            for (const edge of currentlyOpen) {
                if (edge !== winner) hideNow(edge);
            }

            if (winner && !currentlyOpen.includes(winner)) {
                hovered.clear();
                hovered.add(winner);
                revealDirect(winner, event);
            } else {
                hovered.clear();
                consumeGesture(event, 1500);
            }
            return;
        }

        // Case 3: No panel currently open.
        if (isInteractiveIgnored(event.target)) {
            clearGestureSuppression();
            return;
        }

        const { rect, distances } = measureDistances(event.clientX, event.clientY);
        const winner = pickWallpaperEdge(distances, rect, wallpaper.settings, {
            disabledEdges: disabled,
            touchMode: true
        });

        if (winner) {
            hovered.clear();
            hovered.add(winner);
            revealDirect(winner, event);
        } else {
            clearGestureSuppression();
        }
    }

    function handleTouchStartCapture(event) {
        if (!wallpaper.active || isSuspended()) return;
        if (!isSuppressedActive()) return;
        if (suppressedGesture.pointerType !== 'touch' || suppressedGesture.released) return;
        if (isInsideOpenDialog(event.target)) return;
        event.preventDefault?.();
        event.stopPropagation?.();
    }

    function handleTouchFollowupCapture(event) {
        if (!wallpaper.active || isSuspended()) return;
        if (!isSuppressedActive()) return;
        if (suppressedGesture.pointerType !== 'touch') return;
        if (isInsideOpenDialog(event.target)) return;
        event.preventDefault?.();
        event.stopPropagation?.();
    }

    function handlePointerFollowupCapture(event) {
        if (!wallpaper.active || isSuspended()) return;
        if (!isSuppressedActive()) return;
        if (suppressedGesture.pointerId === null || event.pointerId !== suppressedGesture.pointerId) return;
        if (isInsideOpenDialog(event.target)) return;
        event.preventDefault?.();
        event.stopPropagation?.();
    }

    function handleMouseDownCapture(event) {
        if (!wallpaper.active || isSuspended()) return;
        if (!isSuppressedActive()) return;
        if (isInsideOpenDialog(event.target)) return;
        event.preventDefault?.();
        event.stopPropagation?.();
    }

    function handleClickCapture(event) {
        if (!wallpaper.active || isSuspended()) return;
        if (!isSuppressedActive()) return;
        if (isInsideOpenDialog(event.target)) return;
        event.preventDefault?.();
        event.stopPropagation?.();
    }

    function leave(event) {
        if (event?.pointerType === 'touch') return;
        if (event?.pointerType === 'pen' && !penHoverActive) return;
        if (directMode && !penHoverActive) return;
        penHoverActive = false;
        hovered.clear();
        WALLPAPER_EDGES.forEach(hideLater);
    }

    function focusOut() {
        queueMicrotask(() => {
            if (!wallpaper.active || isSuspended()) return;
            if (directMode) {
                scheduleIdleLeave();
                return;
            }
            for (const edge of WALLPAPER_EDGES) {
                if (!hovered.has(edge)) hideLater(edge);
            }
        });
    }

    function onWindowPointerUpOrCancel(event) {
        activePointerIds.delete(event.pointerId);
        if (event.pointerType === 'touch') {
            lastTouchAt = now();
        } else if (event.pointerType === 'pen') {
            lastPenUpAt = now();
        }

        for (const [edge, info] of settleState.entries()) {
            if (info.pointerId === event.pointerId) {
                info.pointerReleased = true;
                info.unlockAt = Math.max(info.unlockAt, now() + POST_UP_CLICK_GUARD_MS);
                scheduleSettleCheck(edge);
            }
        }

        if (suppressedGesture.active && suppressedGesture.pointerId === (event.pointerId ?? null)) {
            suppressedGesture.released = true;
            suppressedGesture.until = now() + POST_UP_CLICK_GUARD_MS;
        }

        if (directMode && openEdges().length > 0 && activePointerIds.size === 0 && !isSuspended()) {
            scheduleIdleLeave();
        }
    }

    function onWindowBlur() {
        activePointerIds.clear();
        clearGestureSuppression();
        if (directMode && openEdges().length > 0 && !isSuspended()) {
            scheduleIdleLeave();
        }
    }

    function onLayoutActivity(event) {
        if (!wallpaper.active || !directMode || isSuspended()) return;
        if (panelContaining(event.target)) {
            scheduleIdleLeave();
        }
    }

    function reset() {
        hovered.clear();
        activePointerIds.clear();
        directMode = false;
        penHoverActive = false;
        clearIdleLeave();
        clearGestureSuppression();
        for (const edge of WALLPAPER_EDGES) {
            cancel(edge);
            clearSettling(edge);
            shown[edge] = false;
        }
    }

    if (windowTarget?.addEventListener) {
        windowTarget.addEventListener('pointerup', onWindowPointerUpOrCancel, { capture: true, passive: true });
        windowTarget.addEventListener('pointercancel', onWindowPointerUpOrCancel, { capture: true, passive: true });
        windowTarget.addEventListener('blur', onWindowBlur);
    }

    watch([layout, () => Boolean(wallpaper.active)], ([el, active], _, onCleanup) => {
        if (!el?.addEventListener) return;
        el.addEventListener('scroll', onLayoutActivity, { capture: true, passive: true });
        el.addEventListener('input', onLayoutActivity, { capture: true, passive: true });
        el.addEventListener('keydown', onLayoutActivity, { capture: true, passive: true });
        if (active) {
            el.addEventListener('touchstart', handleTouchStartCapture, { capture: true, passive: false });
            el.addEventListener('touchmove', handleTouchFollowupCapture, { capture: true, passive: false });
            el.addEventListener('touchend', handleTouchFollowupCapture, { capture: true, passive: false });
            el.addEventListener('mousedown', handleMouseDownCapture, { capture: true });
            el.addEventListener('pointermove', handlePointerFollowupCapture, { capture: true });
            el.addEventListener('pointerup', handlePointerFollowupCapture, { capture: true });
        }
        onCleanup(() => {
            el.removeEventListener('scroll', onLayoutActivity, { capture: true });
            el.removeEventListener('input', onLayoutActivity, { capture: true });
            el.removeEventListener('keydown', onLayoutActivity, { capture: true });
            if (active) {
                el.removeEventListener('touchstart', handleTouchStartCapture, { capture: true });
                el.removeEventListener('touchmove', handleTouchFollowupCapture, { capture: true });
                el.removeEventListener('touchend', handleTouchFollowupCapture, { capture: true });
                el.removeEventListener('mousedown', handleMouseDownCapture, { capture: true });
                el.removeEventListener('pointermove', handlePointerFollowupCapture, { capture: true });
                el.removeEventListener('pointerup', handlePointerFollowupCapture, { capture: true });
            }
        });
    }, { immediate: true });

    watch(() => wallpaper.active, reset);

    if (options.disabledEdges) {
        watch(() => [...getDisabledSet()], (edges) => {
            for (const edge of edges) {
                hideNow(edge);
            }
        });
    }

    if (options.suspended) {
        watch(() => Boolean(unref(options.suspended)), (suspended) => {
            if (suspended) {
                activePointerIds.clear();
                clearGestureSuppression();
                hideAllNow();
            }
        }, { flush: 'sync' });
    }

    if (options.pauseAutoLeave) {
        watch(() => Boolean(unref(options.pauseAutoLeave)), (paused) => {
            if (paused) {
                clearIdleLeave();
            } else if (wallpaper.active && directMode && openEdges().length > 0) {
                scheduleIdleLeave();
            }
        });
    }

    const cleanup = () => {
        if (windowTarget?.removeEventListener) {
            windowTarget.removeEventListener('pointerup', onWindowPointerUpOrCancel, { capture: true });
            windowTarget.removeEventListener('pointercancel', onWindowPointerUpOrCancel, { capture: true });
            windowTarget.removeEventListener('blur', onWindowBlur);
        }
        reset();
    };

    if (getCurrentInstance()) {
        onBeforeUnmount(cleanup);
    } else {
        onScopeDispose(cleanup);
    }

    return {
        shown,
        settling,
        handlePointer: handlePointerMove,
        handlePointerMove,
        handlePointerDown,
        handleClickCapture,
        leave,
        focusOut,
        hideAllNow
    };
}
