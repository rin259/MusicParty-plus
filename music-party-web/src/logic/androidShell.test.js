import test from 'node:test';
import assert from 'node:assert/strict';
import {
    parseCssColor,
    compositeColor,
    isLightColor,
    resolveSystemBarAppearance,
    syncAndroidSystemBars,
    syncAndroidImmersive,
    isAndroidImmersiveHost,
    installAndroidShellSync
} from './androidShell.js';
import { DEFAULT_APPEARANCE } from './theme.js';
import { createThemeRuntime } from './themeRuntime.js';

function makeDoc({ cssVars = {}, dark = false, bodyBg = '', dialogBackdrop = null } = {}) {
    const classes = new Set(dark ? ['dark'] : []);
    const styleMap = new Map(Object.entries(cssVars));
    const root = {
        dataset: { theme: dark ? 'dark' : 'light' },
        classList: {
            toggle(k, on) { if (on) classes.add(k); else classes.delete(k); },
            add(k) { classes.add(k); },
            remove(k) { classes.delete(k); },
            contains(k) { return classes.has(k); },
            has(k) { return classes.has(k); }
        },
        style: {
            setProperty(k, v) { styleMap.set(k, v); },
            getPropertyValue(k) { return styleMap.get(k) ?? ''; },
            removeProperty(k) { styleMap.delete(k); }
        }
    };
    const body = {};
    const openDialog = dialogBackdrop !== null ? { nodeName: 'DIALOG' } : null;
    const doc = {
        documentElement: root,
        body,
        querySelector: (selector) => (selector === 'dialog[open]' ? openDialog : null),
        querySelectorAll: () => []
    };
    const win = {
        getComputedStyle(el, pseudo) {
            if (el === openDialog && pseudo === '::backdrop') {
                return { backgroundColor: dialogBackdrop };
            }
            if (el === body) {
                return { backgroundColor: bodyBg };
            }
            if (el === root) {
                return { getPropertyValue: (k) => styleMap.get(k) ?? '' };
            }
            return { backgroundColor: '', getPropertyValue: () => '' };
        }
    };
    return { doc, win, root };
}

test('parseCssColor parses hex, rgb/rgba, and CSS RGB triplets', () => {
    assert.deepEqual(parseCssColor('#0e1116'), { r: 14, g: 17, b: 22, a: 1 });
    assert.deepEqual(parseCssColor('#abc'), { r: 170, g: 187, b: 204, a: 1 });
    assert.deepEqual(parseCssColor('rgb(239, 239, 239)'), { r: 239, g: 239, b: 239, a: 1 });
    assert.deepEqual(parseCssColor('rgba(10, 14, 20, 0.7)'), { r: 10, g: 14, b: 20, a: 0.7 });
    assert.deepEqual(parseCssColor('rgb(10 14 20 / 50%)'), { r: 10, g: 14, b: 20, a: 0.5 });
    assert.deepEqual(parseCssColor('249 250 251'), { r: 249, g: 250, b: 251, a: 1 });
    assert.equal(parseCssColor('transparent'), null);
    assert.equal(parseCssColor(''), null);
});

test('compositeColor and isLightColor evaluate WCAG luminance accurately', () => {
    const white = { r: 255, g: 255, b: 255, a: 1 };
    const dark = { r: 14, g: 17, b: 22, a: 1 };
    assert.equal(isLightColor(white), true);
    assert.equal(isLightColor(dark), false);

    // 70% dark scrim over white yields dark surface -> light icons needed
    const dimmed = compositeColor({ r: 10, g: 14, b: 20, a: 0.7 }, white);
    assert.equal(isLightColor(dimmed), false);
});

test('resolveSystemBarAppearance reads --medical-50 immediately and handles Cinder Wall and dialogs', () => {
    const standardLight = makeDoc({ cssVars: { '--medical-50': '249 250 251' }, dark: false });
    assert.deepEqual(resolveSystemBarAppearance(standardLight.doc, standardLight.win), {
        bgColor: '#f9fafb',
        topColor: '#f9fafb',
        bottomColor: '#f9fafb',
        lightStatus: true,
        lightNav: true
    });

    const standardDark = makeDoc({ cssVars: { '--medical-50': '14 17 22' }, dark: true });
    assert.deepEqual(resolveSystemBarAppearance(standardDark.doc, standardDark.win), {
        bgColor: '#0e1116',
        topColor: '#0e1116',
        bottomColor: '#0e1116',
        lightStatus: false,
        lightNav: false
    });

    const cinderLight = makeDoc({ cssVars: { '--medical-50': '239 239 239' }, dark: false });
    assert.equal(resolveSystemBarAppearance(cinderLight.doc, cinderLight.win).lightStatus, true);

    const cinderDark = makeDoc({ cssVars: { '--medical-50': '11 12 14' }, dark: true });
    assert.equal(resolveSystemBarAppearance(cinderDark.doc, cinderDark.win).lightStatus, false);

    // Light page with open modal dialog dark backdrop -> bars become dark -> lightStatus/lightNav = false
    const modalOverLight = makeDoc({
        cssVars: { '--medical-50': '249 250 251', '--scrim': '10 14 20' },
        dark: false,
        dialogBackdrop: 'rgba(10, 14, 20, 0.7)'
    });
    const modalBars = resolveSystemBarAppearance(modalOverLight.doc, modalOverLight.win);
    assert.equal(modalBars.bgColor, '#f9fafb');
    assert.equal(modalBars.lightStatus, false);
    assert.equal(modalBars.lightNav, false);
});

test('AndroidBridge helpers report state safely with and without bridge', () => {
    const { doc, win } = makeDoc({ cssVars: { '--medical-50': '14 17 22' }, dark: true });
    assert.equal(syncAndroidSystemBars(win, doc), null);
    assert.equal(syncAndroidImmersive(true, win), false);
    assert.equal(isAndroidImmersiveHost(win), false);

    const calls = [];
    const immersiveCalls = [];
    win.AndroidBridge = {
        updateSystemBars: (payload) => calls.push(JSON.parse(payload)),
        setImmersive: (active) => immersiveCalls.push(active)
    };
    const state = syncAndroidSystemBars(win, doc);
    assert.equal(state.lightStatus, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].bgColor, '#0e1116');
    assert.equal(syncAndroidImmersive(true, win), true);
    assert.deepEqual(immersiveCalls, [true]);
    assert.equal(isAndroidImmersiveHost(win), true);
});

test('createThemeRuntime pushes dark bar state even when OS prefers light mode (and vice versa)', () => {
    const updates = [];
    const storageMap = new Map();
    const storage = {
        getItem: (k) => storageMap.get(k) ?? null,
        setItem: (k, v) => storageMap.set(k, v),
        removeItem: (k) => storageMap.delete(k)
    };
    const media = new EventTarget();
    media.matches = false; // OS is in light mode
    const win = new EventTarget();
    win.matchMedia = () => media;
    win.CustomEvent = class extends Event { constructor(type, args) { super(type); this.detail = args.detail; } };
    win.AndroidBridge = {
        updateSystemBars: (json) => updates.push(JSON.parse(json))
    };

    const { doc } = makeDoc();
    doc.documentElement.dataset = {};
    const runtime = createThemeRuntime({ win, doc, storage });

    // Initial follows OS (light)
    assert.equal(updates.at(-1).lightStatus, true);
    assert.equal(updates.at(-1).lightNav, true);

    // User switches MusicParty to dark while OS remains light -> bar icons must switch to light (lightStatus=false)
    runtime.save({ ...DEFAULT_APPEARANCE, mode: 'dark' });
    assert.equal(updates.at(-1).lightStatus, false);
    assert.equal(updates.at(-1).lightNav, false);

    // User switches back to light while OS switches to dark -> bar icons must switch to dark (lightStatus=true)
    media.matches = true;
    media.dispatchEvent(new Event('change'));
    runtime.save({ ...DEFAULT_APPEARANCE, mode: 'light' });
    assert.equal(updates.at(-1).lightStatus, true);
    assert.equal(updates.at(-1).lightNav, true);

    runtime.dispose();
});

test('installAndroidShellSync registers listener and cleans up cleanly', () => {
    const updates = [];
    const { doc, win } = makeDoc({ cssVars: { '--medical-50': '14 17 22' }, dark: true });
    const target = new EventTarget();
    win.addEventListener = target.addEventListener.bind(target);
    win.removeEventListener = target.removeEventListener.bind(target);
    win.AndroidBridge = {
        updateSystemBars: (json) => updates.push(JSON.parse(json))
    };

    const dispose = installAndroidShellSync({ win, doc });
    assert.equal(win.__mpAndroidShellManaged, true);
    assert.equal(typeof win.__mpSyncAndroidShell, 'function');
    assert.equal(updates.length, 1);

    target.dispatchEvent(new Event('music-party:theme-change'));
    assert.equal(updates.length, 2);

    dispose();
    assert.equal(win.__mpSyncAndroidShell, undefined);
    target.dispatchEvent(new Event('music-party:theme-change'));
    assert.equal(updates.length, 2);
});
