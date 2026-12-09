import test from 'node:test';
import assert from 'node:assert/strict';
import {
    besselJ,
    AudioVisualizer,
    sampleSpectrumFrequency,
    logFrequencyPosition,
    spectrumStats,
    spectrumBandEnergy
} from './AudioVisualizer.js';

test('Bessel J_m series accurately captures circular membrane eigenmodes and roots', () => {
    // J_0(0) = 1, J_1(0) = 0, J_2(0) = 0
    assert.equal(besselJ(0, 0), 1);
    assert.equal(besselJ(1, 0), 0);
    assert.equal(besselJ(2, 0), 0);

    // Known first zeros of Bessel functions:
    // J_0: 2.404825
    // J_1: 3.831706
    // J_2: 5.135622
    assert.ok(Math.abs(besselJ(0, 2.404825)) < 1e-4, 'J0 root at 2.4048');
    assert.ok(Math.abs(besselJ(1, 3.831706)) < 1e-4, 'J1 root at 3.8317');
    assert.ok(Math.abs(besselJ(2, 5.135622)) < 1e-4, 'J2 root at 5.1356');
});

test('spectrum helper functions preserve linear dynamic range and log mapping', () => {
    const raw = new Uint8Array(256).fill(128);
    const stats = spectrumStats(raw, 48000, 2048, 20, 20000);
    assert.ok(stats.mean > 0);
    assert.equal(stats.clip, false);

    const energy = spectrumBandEnergy(raw, 48000, 2048, 20, 300, 60);
    assert.ok(energy > 0 && energy <= 1);

    const logLow = logFrequencyPosition(0);
    const logHigh = logFrequencyPosition(1);
    assert.equal(Math.round(logLow), 45);
    assert.equal(Math.round(logHigh), 16000);
});

test('AudioVisualizer initializes, calculates acoustic graticule and surrounds cleanly', () => {
    const vis = new AudioVisualizer();
    assert.equal(vis.rings.length, 4);

    // Mock canvas
    const calls = [];
    const mockCtx = {
        setTransform: () => {},
        clearRect: () => {},
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        closePath: () => {},
        moveTo: (x, y) => calls.push(['moveTo', x, y]),
        lineTo: (x, y) => calls.push(['lineTo', x, y]),
        arc: () => {},
        stroke: () => {},
        fill: () => {},
        setLineDash: () => {},
        createRadialGradient: () => ({ addColorStop: () => {} })
    };
    const mockCanvas = {
        clientWidth: 800,
        clientHeight: 800,
        width: 1200,
        height: 1200,
        getContext: () => mockCtx
    };

    vis.mount(mockCanvas);
    vis.layoutRings(300);

    assert.ok(vis.innerRadius > 0);
    assert.ok(vis.maxOuter > vis.innerRadius);
    assert.ok(vis.radialSpan > 0);

    // Simulate spectrum input
    vis.setPlaying(true);
    vis.setSpectrum({
        data: new Uint8Array(1024).fill(140),
        sampleRate: 48000,
        fftSize: 2048
    });

    vis.impulse();
    assert.ok(vis.speedMultiplier > 1);

    // Draw one step
    vis.draw(1 / 60);

    const status = vis.getStatus();
    assert.equal(status.active, true);
    assert.equal(status.rings, 4);

    // Sustained sub-bass test: ensure AC drive keeps cone oscillating rather than settling to DC 0
    let minXw = Infinity;
    let maxXw = -Infinity;
    for (let frame = 0; frame < 60; frame++) {
        vis.setSpectrum({
            data: new Uint8Array(1024).fill(250), // 100% full loud signal
            sampleRate: 48000,
            fftSize: 2048
        });
        vis.draw(1 / 60);
        minXw = Math.min(minXw, vis.radState.xw);
        maxXw = Math.max(maxXw, vis.radState.xw);
    }
    assert.ok(minXw < 0 && maxXw > 0, `Cone must oscillate across 0: min=${minXw}, max=${maxXw}`);
    assert.ok(maxXw - minXw > 0.0001, 'Cone must retain active dynamic range under sustained loud bass');

    vis.unmount();
});

test('SpectralWordmark responds to spectrum, remeasures cleanly and restores amber glow', async () => {
    const { SpectralWordmark } = await import('./SpectralWordmark.js');
    const wordmark = new SpectralWordmark();

    const letters = Array.from({ length: 11 }, () => ({
        style: { opacity: '', color: '' }
    }));
    const mockRoot = {
        querySelectorAll: () => letters
    };

    wordmark.attach(mockRoot);
    assert.equal(wordmark.letters.length, 11);

    // Feed spectrum across a few frames to simulate real audio attack
    for (let frame = 0; frame < 5; frame++) {
        wordmark.setSpectrum({
            data: new Uint8Array(1024).fill(220),
            sampleRate: 48000,
            fftSize: 2048
        });
        await new Promise(r => setTimeout(r, 16));
    }

    // Remeasure must not destroy letters or kill active state
    wordmark.remeasure();
    assert.equal(wordmark.letters.length, 11);

    // Draw one frame
    wordmark.draw(1 / 30);

    // Verify letters lit up with warm amber glow
    for (let i = 0; i < 11; i++) {
        assert.ok(Number(letters[i].style.opacity) > 0.25, `Letter ${i} must respond with visible opacity`);
        assert.ok(letters[i].style.color.startsWith('rgb('), `Letter ${i} must have dynamic color`);
    }

    wordmark.unmount();
    assert.equal(wordmark.letters.length, 0);
});

test('theme-linked spectral wordmark uses the current theme endpoint', async () => {
    const { SpectralWordmark } = await import('./SpectralWordmark.js');
    const letters = [{ style: { opacity: '', color: '' } }];
    const wordmark = new SpectralWordmark();
    wordmark.attach({ querySelectorAll: () => letters });
    for (let i = 0; i < 5; i++) {
        wordmark.setSpectrum({ data: new Uint8Array(1024).fill(220), sampleRate: 48000, fftSize: 2048 });
        await new Promise(r => setTimeout(r, 16));
    }
    wordmark.draw(1 / 30);
    assert.match(letters[0].style.color, /^rgb\(/);
    wordmark.unmount();
});

test('AudioVisualizer gain scales energy and band response monotonically', () => {
    const runWithGain = (gain) => {
        const vis = new AudioVisualizer();
        vis.setGain(gain);
        vis.setPlaying(true);
        const payload = { data: new Uint8Array(1024).fill(120), sampleRate: 48000, fftSize: 2048 };
        for (let i = 0; i < 6; i++) vis.setSpectrum(payload);
        return { energy: vis.energy, low: vis.band.low };
    };
    const lowGain = runWithGain(0.5);
    const stdGain = runWithGain(1.0);
    const highGain = runWithGain(2.0);
    assert.ok(lowGain.energy < stdGain.energy && stdGain.energy < highGain.energy,
        `expected monotonic energy: ${lowGain.energy} < ${stdGain.energy} < ${highGain.energy}`);
    assert.ok(lowGain.low < stdGain.low && stdGain.low < highGain.low,
        `expected monotonic low band: ${lowGain.low} < ${stdGain.low} < ${highGain.low}`);
});

test('AudioVisualizer layoutCustomRings applies progressive SVG spacing cleanly', () => {
    const vis = new AudioVisualizer();
    const mockCtx = {
        setTransform: () => {},
        clearRect: () => {},
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        closePath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        arc: () => {},
        stroke: () => {},
        fill: () => {},
        setLineDash: () => {},
        createRadialGradient: () => ({ addColorStop: () => {} })
    };
    const mockCanvas = {
        clientWidth: 1180,
        clientHeight: 1180,
        width: 1200,
        height: 1200,
        getContext: () => mockCtx
    };

    vis.mount(mockCanvas);
    vis.fitResolution(1400);
    vis.layoutCustomRings([550, 460, 404, 372]);

    assert.equal(vis.rings.every(r => r.visible), true);
    const [r0, r1, r2, r3] = vis.rings.map(r => r.radius);
    assert.ok(r0 > r1 && r1 > r2 && r2 > r3);
    assert.ok((r0 - r1) > (r1 - r2) && (r1 - r2) > (r2 - r3), 'progressive spacing must be preserved');
    assert.ok(vis.innerRadius === r3 && vis.maxOuter === r0);

    vis.setPlaying(true);
    vis.draw(1 / 60);
    vis.unmount();
});

test('bandPitch resolves the dominant bass bin with sub-bin precision', async () => {
    const { bandPitch } = await import('./AudioVisualizer.js');
    // 与实机一致：analyser.fftSize = 2048，频谱长度 1024
    const n = 1024, sampleRate = 44100, fftSize = 2048;
    const binHz = sampleRate / fftSize;
    const bin = (hz) => Math.round(hz / binHz);
    const make = (pairs) => {
        const a = new Uint8Array(n);
        for (const [hz, level] of pairs) a[bin(hz)] = level;
        return a;
    };
    // 40Hz 有能量、60Hz 更响：质心要落在两者之间，且被更响的那个拉过去
    const spec = make([[40, 200], [60, 255]]);
    const c = bandPitch(spec, sampleRate, fftSize, 28, 85);
    assert.ok(c > 40 && c < 60, `质心应落在两峰之间，实际 ${c}`);
    // 只有 30Hz 时跟着 30Hz
    const low = bandPitch(make([[30, 255]]), sampleRate, fftSize, 28, 85);
    assert.ok(low < 33, `应贴近 30Hz，实际 ${low}`);
    // 空频谱回 null
    assert.equal(bandPitch(new Uint8Array(n), sampleRate, fftSize, 28, 85), null);
});

test('the drive frequency follows the measured bass pitch and stays in the sub range', async () => {
    const { AudioVisualizer } = await import('./AudioVisualizer.js');
    const vis = new AudioVisualizer();
    const sampleRate = 44100, fftSize = 2048, binHz = sampleRate / fftSize;
    const spectrumAt = (hz) => {
        const a = new Uint8Array(1024);
        a[Math.round(hz / binHz)] = 255;
        return a;
    };
    const payload = (hz) => ({ data: spectrumAt(hz), sampleRate, fftSize });

    // 平滑看的是两次调用之间的时间差，同毫秒连发几乎不会推进，所以推进假时钟
    let t = 0;
    const realNow = performance.now;
    performance.now = () => t;
    try {
        assert.ok(Math.abs(vis.fundFreq - 36) < 0.5, '初始仍是箱体调谐频率');
        for (let i = 0; i < 120; i++) { t += 16; vis.setSpectrum(payload(70)); }
        assert.ok(vis.fundFreq > 55, `应被拉到 70Hz 附近，实际 ${vis.fundFreq.toFixed(1)}`);
        // 超出次低频也要夹住
        for (let i = 0; i < 120; i++) { t += 16; vis.setSpectrum(payload(200)); }
        assert.ok(vis.fundFreq <= 85, `应夹在 85Hz 内，实际 ${vis.fundFreq.toFixed(1)}`);
        // 低音安静时保持不动，不被别处噪声带跑
        const held = vis.fundFreq;
        for (let i = 0; i < 60; i++) { t += 16; vis.setSpectrum({ data: new Uint8Array(1024), sampleRate, fftSize }); }
        assert.ok(Math.abs(vis.fundFreq - held) < 0.5, '安静时应保持上一个频率');
    } finally {
        performance.now = realNow;
    }
});
