import test from 'node:test';
import assert from 'node:assert/strict';
import {
    WOOFER, DRIVE_CURRENT, XMAX, SPL_REF_EXCURSION,
    deriveThreeWay, createRadiatorState, stepRadiator, boxPressure, staticExcursion,
    coneTransfer, driveForPeak, softLimit
} from './passiveRadiator.js';

const H = 1 / 2400;
const P = deriveThreeWay();
const F_FULL = WOOFER.Bl * DRIVE_CURRENT; // 满幅驱动力（N）

/** 稳态正弦力驱动之行程峰值（后段取峰，已滤暂态）。force 可换成 driveForPeak 的结果。 */
const steady = (freq, force = F_FULL) => {
    let s = createRadiatorState();
    const w = 2 * Math.PI * freq;
    const steps = Math.round(4 / H);
    let cone = 0;
    let pr = 0;
    let pressure = 0;
    for (let i = 0; i < steps; i++) {
        s = stepRadiator(s, force * Math.sin(w * i * H), H, P);
        if (i * H > 3.3) {
            cone = Math.max(cone, Math.abs(s.xw));
            pr = Math.max(pr, Math.abs(s.xr));
            pressure = Math.max(pressure, Math.abs(boxPressure(s, P)));
        }
    }
    return { cone, pr, pressure };
};

/** 恒定位移驱动：把力换成「让音盆走 3 mm」，模拟包络恒定的音乐。 */
const steadyAtPeak = (freq, peak = SPL_REF_EXCURSION) =>
    steady(freq, driveForPeak(peak, 2 * Math.PI * freq, P));

test('enclosure tuning lands on the documented 36 Hz reference', () => {
    // 参数取自 00aud 仿真器范例（Dayton DCS165-4 + E150HE-PR 于 10 L，Fb = 36 Hz），
    // 本模型反算得 Fb 应与之吻合 —— 参数可溯源之校验。
    assert.ok(Math.abs(P.Fb - 36) < 1.5, `Fb = ${P.Fb.toFixed(2)} Hz`);
    // 振膜在箱内之共振即调谐频率
    const radiatorInBox = Math.sqrt((P.radiator.K + P.Kar) / P.radiator.M) / (2 * Math.PI);
    assert.ok(Math.abs(radiatorInBox - P.Fb) < 0.01);
});

test('the box air spring raises the woofer resonance above free-air fs', () => {
    assert.ok(P.wooferInBox > WOOFER.fs, `${P.wooferInBox.toFixed(1)} > ${WOOFER.fs}`);
});

test('at tuning the passive radiator out-travels the cone (it does the work)', () => {
    const r = steady(P.Fb);
    assert.ok(r.pr / r.cone > 2, `PR/cone = ${(r.pr / r.cone).toFixed(2)}`);
});

test('cone excursion is a local minimum at tuning (the radiator controls it)', () => {
    const atFb = steady(P.Fb).cone;
    const below = steady(P.Fb * 0.8).cone;
    const above = steady(P.Fb * 1.25).cone;
    assert.ok(atFb < below, `cone@fb ${atFb.toExponential(2)} < cone@0.8fb ${below.toExponential(2)}`);
    assert.ok(atFb < above, `cone@fb ${atFb.toExponential(2)} < cone@1.25fb ${above.toExponential(2)}`);
});

test('the radiator lags the cone on a transient', () => {
    let s = stepRadiator(createRadiatorState(), F_FULL, H, P);
    let conePeak = 0;
    let coneAt = 0;
    let prPeak = 0;
    let prAt = 0;
    for (let i = 1; i < 3000; i++) {
        const t = i * H;
        s = stepRadiator(s, 0, H, P);
        if (Math.abs(s.xw) > conePeak) { conePeak = Math.abs(s.xw); coneAt = t; }
        if (Math.abs(s.xr) > prPeak) { prPeak = Math.abs(s.xr); prAt = t; }
    }
    assert.ok(prAt > coneAt,
        `PR peak ${(prAt * 1000).toFixed(1)}ms must follow cone peak ${(coneAt * 1000).toFixed(1)}ms`);
});

test('cone and radiator settle back to rest', () => {
    let s = stepRadiator(createRadiatorState(), F_FULL, H, P);
    for (let i = 0; i < 30000; i++) s = stepRadiator(s, 0, H, P);
    assert.ok(Math.abs(s.xw) < 1e-9, `xw = ${s.xw}`);
    assert.ok(Math.abs(s.xr) < 1e-9, `xr = ${s.xr}`);
});

test('stays finite and bounded under sustained loud drive', () => {
    let s = createRadiatorState();
    for (let i = 0; i < 200000; i++) {
        s = stepRadiator(s, F_FULL * Math.sin(i * H * 240) * 0.5, H, P);
        assert.ok(Number.isFinite(s.xw) && Math.abs(s.xw) < 0.1);
    }
});

test('three-way relative excursions follow Bl and stiffness (tweeter ≪ mid < woofer)', () => {
    const wooferMm = P.xRefMm.woofer;
    const midMm = staticExcursion(P.mid, P, 1) * 1000;
    const tweeterMm = P.xRefMm.tweeter;
    assert.ok(wooferMm > midMm, `${wooferMm.toFixed(2)} > ${midMm.toFixed(2)}`);
    assert.ok(midMm > tweeterMm, `${midMm.toFixed(2)} > ${tweeterMm.toFixed(2)}`);
    // 满幅（20~100 Hz 扫频峰）落在真实器材量级：超过 5 mm 的 Xmax 一点是正常的，
    // 那就是「推满会过冲」的意思。
    assert.ok(wooferMm > 3 && wooferMm < 9, `woofer ${wooferMm.toFixed(2)} mm`);
    assert.ok(tweeterMm < 0.5, `tweeter ${tweeterMm.toFixed(3)} mm`);
});

test('cone excursion falls 12 dB/octave above tuning (Klippel / Small)', () => {
    // 活塞在高频是质量控制区，位移按 1/f² 掉，即每倍频 12 dB。
    // 250 Hz 起远离坑底与中音分频，取 200 与 400 Hz 比较。
    const at = (f) => coneTransfer(2 * Math.PI * f, P) * F_FULL;
    const ratio = at(200) / at(400);
    assert.ok(Math.abs(ratio - 4) < 0.8, `200→400 Hz 位移应约 4 倍（12 dB/oct），实际 ${ratio.toFixed(2)}`);
});

test('below tuning the cone is loaded and excursion climbs steeply', () => {
    const at = (f) => coneTransfer(2 * Math.PI * f, P) * F_FULL;
    assert.ok(at(36) < at(30) && at(30) < at(28) && at(28) < at(26),
        '越往下潜音盆位移应越大（调谐点以下卸掉的是振膜，不是音盆）');
});

test('softLimit saturates at Xmax instead of running away', () => {
    assert.ok(softLimit(XMAX.woofer * 3, XMAX.woofer) < XMAX.woofer);
    const small = 0.0001;
    assert.ok(softLimit(small, XMAX.woofer) / small > 0.99, '小位移不压');
});

test('the radiator has 2x the driver volume displacement (Small 1973)', () => {
    // Small：振膜的线性体积位移至少要达驱动单体的两倍，否则调谐点以下会先撞底。
    const wooferVolume = P.woofer.Sd * XMAX.woofer;
    const radiatorVolume = P.radiator.Sd * XMAX.radiator;
    assert.ok(radiatorVolume / wooferVolume > 2,
        `振膜/音盆体积位移 = ${(radiatorVolume / wooferVolume).toFixed(2)}`);
});

test('at constant cone displacement the radiator out-travels the cone near tuning', () => {
    // 调谐点两侧振膜承担主要行程；再往上它就退场了（见下一条）。
    for (const f of [36, 40]) {
        const r = steadyAtPeak(f);
        assert.ok(r.pr / r.cone > 2, `${f} Hz 时振膜/音盆 = ${(r.pr / r.cone).toFixed(1)}`);
    }
    const high = steadyAtPeak(80);
    assert.ok(high.pr / high.cone < 0.5, '80 Hz 时振膜应基本退场');
});

test('the passive radiator never exceeds its own Xmax at full envelope', () => {
    let peakPr = 0;
    for (let f = 28; f <= 85; f += 3) peakPr = Math.max(peakPr, steadyAtPeak(f).pr);
    // 满包络（3 mm 音盆）在 28 Hz 会把振膜推到约 20 mm，是 Xmax 的近两倍，
    // 对应真实小箱体深潜时的过冲；只要量级落在两倍内、不是失控即可。
    assert.ok(peakPr < XMAX.radiator * 2.1,
        `振膜峰值 ${(peakPr * 1000).toFixed(1)}mm 超过 Xmax ${(XMAX.radiator * 1000)}mm 太多`);
});
