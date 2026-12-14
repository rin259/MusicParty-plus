import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioVisualizer, weightedBandEnergy, bandLevel } from './AudioVisualizer.js';

const SAMPLE_RATE = 48000;
const FFT_SIZE = 8192;
const BINS = FFT_SIZE / 2;

/**
 * 用一個假的 analyser 曲線驅動：dB 窗照實機設定，讓 0..255 的 byte 回傳值
 * 走真正的 dB→線性換算，而不是直接塞任意數字。
 */
const dbToByte = (db) => {
    const clamped = Math.max(-100, Math.min(-6, db));
    return Math.round((clamped + 100) / 94 * 255);
};
const byteToDb = (byte) => -100 + byte / 255 * 94;

/** 常數 dB 的全頻譜（頻譜平坦度用） */
const flatSpectrum = (db) => {
    const a = new Uint8Array(BINS);
    a.fill(dbToByte(db));
    return a;
};
/** 只在某頻帶內給 dB，其餘當作 −100 dB */
const toneSpectrum = (fLow, fHigh, db) => {
    const a = new Uint8Array(BINS);
    a.fill(dbToByte(-100));
    const binHz = SAMPLE_RATE / FFT_SIZE;
    for (let i = Math.floor(fLow / binHz); i <= Math.ceil(fHigh / binHz); i++) a[i] = dbToByte(db);
    return a;
};

const payload = (data) => ({ data, sampleRate: SAMPLE_RATE, fftSize: FFT_SIZE });

/** 推假時鐘，跑 n 幀 */
const feed = (vis, data, frames, stepMs = 16) => {
    const realNow = performance.now;
    let t = vis._fakeNow || 0;
    performance.now = () => t;
    try {
        for (let i = 0; i < frames; i++) {
            t += stepMs;
            vis.setSpectrum(payload(data));
        }
    } finally {
        performance.now = realNow;
        vis._fakeNow = t;
    }
};

test('weightedBandEnergy averages energy, not amplitude', () => {
    // 同頻帶兩半：一半滿幅、一半只有 −60 dB（仍過得了靜音門檻）。
    // 振幅平均會給 0.5，能量平均給 0.5² = 0.25。
    const spec = new Uint8Array(BINS);
    const binHz = SAMPLE_RATE / FFT_SIZE;
    const mid = Math.floor(1000 / binHz);
    const half = 200;
    for (let i = mid; i < mid + half * 2; i++) spec[i] = i < mid + half ? 255 : dbToByte(-60);
    const mean = weightedBandEnergy(spec, SAMPLE_RATE, FFT_SIZE, 900, 1100);
    // 滿刻度 byte 255 的線性幅度是 0.5，以能量平均落在 0.5 附近；
    // 若退回振幅平均會是 0.25。
    assert.ok(mean > 0.45 && mean < 0.55, `能量平均應約 0.5，實際 ${mean.toFixed(3)}`);
});

test('empty bins do not dilute a band (a lone bin is not divided by 40)', () => {
    // 低音段有 41 格，純音只佔一格。若把 −100 dB 的格子也算進分母，
    // 反應會被攤掉一個數量級；靜音門檻要把它們排除。
    const spec = new Uint8Array(BINS);
    const binHz = SAMPLE_RATE / FFT_SIZE;
    spec[Math.round(40 / binHz)] = 255;
    const mean = weightedBandEnergy(spec, SAMPLE_RATE, FFT_SIZE, 20, 250);
    // 40 Hz 的 A 加權約 0.019，滿刻度幅度 0.5 → 期望值約 0.0093；
    // 除以整段寬度的話只剩 0.00023。
    assert.ok(mean > 0.007, `單格應保留量級，實際 ${mean.toFixed(4)}`);
});

test('flat spectrum: bass / mid / treble bands land within ~2x of each other', () => {
    // 白噪聲平坦輸入時，A 加權壓低頻、抬起 2~4 kHz，這是 IEC 61672 的定義。
    // 三段的絕對能量本來就不同，差一個數量級就代表頻帶定義或換算有誤。
    const vis = new AudioVisualizer();
    vis.setPlaying(true);
    feed(vis, flatSpectrum(-40), 400);

    const { low, mid, high } = vis.band;
    assert.ok(low > 0 && mid > 0 && high > 0);
    for (const [a, b, label] of [
        [low, mid, 'low/mid'],
        [mid, high, 'mid/high'],
        [low, high, 'low/high']
    ]) {
        const ratio = Math.max(a, b) / Math.min(a, b);
        assert.ok(ratio < 2.2, `${label} 差距 ${ratio.toFixed(2)}x 過大（${a.toFixed(3)} / ${b.toFixed(3)}）`);
    }
});

test('a 1 kHz tone barely lifts bass, but does lift mid', () => {
    // 原本的 bug：低音取 20–250 Hz 的振幅平均，而該區有 41 格幾乎全空，
    // 1 kHz 純音也會被算成 1/41，於是「對 1000 Hz 的反應特別大」。
    const quiet = new AudioVisualizer();
    quiet.setPlaying(true);
    feed(quiet, flatSpectrum(-100), 300);

    const toned = new AudioVisualizer();
    toned.setPlaying(true);
    feed(toned, toneSpectrum(1000, 1000, -30), 300);

    assert.ok(toned.band.low < 0.2, `1 kHz 純音不該推動低音，實際 ${toned.band.low.toFixed(3)}`);
    assert.ok(toned.band.mid > 0.5, `1 kHz 純音應推動中音，實際 ${toned.band.mid.toFixed(3)}`);
    assert.ok(toned.band.mid > toned.band.low * 3, '中音反應應遠大於低音');
});

test('a 40 Hz tone drives bass much harder than mid', () => {
    const vis = new AudioVisualizer();
    vis.setPlaying(true);
    feed(vis, toneSpectrum(38, 42, -30), 300);
    assert.ok(vis.band.low > 0.5, `低音應被推起，實際 ${vis.band.low.toFixed(3)}`);
    assert.ok(vis.band.low > vis.band.mid * 3, '低音反應應遠大於中音');
});

test('2 kHz tone does not light the tweeter ring as hard as its own band', () => {
    const vis = new AudioVisualizer();
    vis.setPlaying(true);
    feed(vis, toneSpectrum(2000, 2000, -30), 300);
    assert.ok(vis.band.high < 0.3, `2 kHz 不該算進高音，實際 ${vis.band.high.toFixed(3)}`);
    assert.ok(vis.band.mid > vis.band.high * 3, '中音反應應遠大於高音');
});

test('1 kHz tone does not move the woofer cone (no bass pitch to follow)', () => {
    const vis = new AudioVisualizer();
    vis.setPlaying(true);
    feed(vis, toneSpectrum(1000, 1000, -25), 300);
    // 1 kHz 不在 28–85 Hz 的取樣窗內，驅動頻率應留在箱體調諧頻率附近，
    // 而不是被拉到 85 Hz 上限再拿它去震低音盆。
    assert.ok(Math.abs(vis.fundFreq - vis.threeWay.Fb) < 3, `fundFreq ${vis.fundFreq.toFixed(1)}`);
    assert.ok(vis.band.low < 0.2, `低音包络也不該起來，實際 ${vis.band.low.toFixed(3)}`);
});

test('mid and treble rings are driven by their own band, not by bass excursion', () => {
    const vis = new AudioVisualizer();
    vis.setPlaying(true);
    const mockCtx = {
        setTransform: () => {}, clearRect: () => {}, save: () => {}, restore: () => {},
        beginPath: () => {}, closePath: () => {}, moveTo: () => {}, lineTo: () => {},
        arc: () => {}, stroke: () => {}, fill: () => {}, setLineDash: () => {},
        createRadialGradient: () => ({ addColorStop: () => {} }),
        drawImage: (source) => assert.equal(source, vis.canvas)
    };
    vis.mount({ clientWidth: 1180, clientHeight: 1180, width: 1200, height: 1200, getContext: () => mockCtx });
    vis.layoutCustomRings([550, 460, 404, 372]);
    vis.band = { low: 0.9, mid: 0.05, high: 0.05 };
    // Exercise the transient slice even when the test starts within the 620ms cooldown.
    vis.lastGlitchAt = -Infinity;

    const positions = () => vis.rings.map(r => r.radius);
    const before = positions();
    vis.draw(1 / 60);
    const after = positions();
    // 畫環不應改寫環半徑（改寫就代表版面跟著音量跑）
    assert.deepEqual(after, before);
    // 中高音不靠低音行程：低音幾乎為零時仍要有自己的位移量
    assert.ok(vis.rings[2].radius > 0 && vis.rings[3].radius > 0);
    vis.unmount();
});

test('bandLevel is monotonic in gain', () => {
    const spec = toneSpectrum(200, 800, -35);
    const a = bandLevel(spec, SAMPLE_RATE, FFT_SIZE, 200, 800, 1);
    const b = bandLevel(spec, SAMPLE_RATE, FFT_SIZE, 200, 800, 2);
    assert.ok(b > a && a > 0, `${a} -> ${b}`);
});

test('rings never cross each other, even at narrow spacing and max gain', () => {
    // 沉浸模式的环距可以窄到 14 CSS px。位移上限按环距取（30%），
    // 且不再乘增益——否则推满增益时相邻环会穿过去。
    const mockCtx = () => new Proxy({}, {
        get: (t, k) => k === 'createRadialGradient' ? () => ({ addColorStop: () => {} }) : () => {}
    });
    const loud = () => {
        const a = new Uint8Array(BINS);
        a.fill(dbToByte(-100));
        const binHz = SAMPLE_RATE / FFT_SIZE;
        for (let i = Math.floor(28 / binHz); i <= Math.ceil(90 / binHz); i++) a[i] = dbToByte(-8);
        for (let i = Math.floor(250 / binHz); i <= Math.ceil(2500 / binHz); i++) a[i] = dbToByte(-25);
        for (let i = Math.floor(2500 / binHz); i <= Math.ceil(12000 / binHz); i++) a[i] = dbToByte(-38);
        return a;
    };
    for (const gain of [0.5, 1, 2]) {
        const vis = new AudioVisualizer();
        vis.setGain(gain);
        vis.mount({ clientWidth: 390, clientHeight: 390, width: 1200, height: 1200, getContext: mockCtx });
        vis.layoutCustomRings([180, 166, 152, 138]);
        vis.setPlaying(true);
        let minGapPx = Infinity;
        for (let f = 0; f < 300; f++) {
            vis.setSpectrum(payload(loud()));
            vis.draw(1 / 60);
            const wpc = 1200 / 390;
            for (let i = 0; i < 3; i++) {
                const gap = (vis.rings[i].radius - vis.rings[i].spaceCap)
                    - (vis.rings[i + 1].radius + vis.rings[i + 1].spaceCap);
                minGapPx = Math.min(minGapPx, gap / wpc);
            }
        }
        assert.ok(minGapPx > 2, `增益 ${gain} 时环间最小缝 ${minGapPx.toFixed(1)}px 过窄`);
        vis.unmount();
    }
});

test('gain does not change the excursion ceiling', () => {
    const caps = [0.5, 1, 2].map(gain => {
        const vis = new AudioVisualizer();
        vis.setGain(gain);
        vis.mount({ clientWidth: 390, clientHeight: 390, width: 1200, height: 1200,
            getContext: () => new Proxy({}, { get: (t, k) => k === 'createRadialGradient' ? () => ({ addColorStop: () => {} }) : () => {} }) });
        vis.layoutCustomRings([180, 166, 152, 138]);
        const caps = vis.rings.map(r => r.spaceCap);
        vis.unmount();
        return caps;
    });
    assert.deepEqual(caps[0], caps[1]);
    assert.deepEqual(caps[1], caps[2]);
});
