import {
    deriveThreeWay, createRadiatorState, stepRadiator, coneAccel, boxPressure, staticExcursion,
    XMAX, driveForLevel
} from './passiveRadiator.js';
import { fidelity } from './Fidelity.js';
import { getVisualTheme } from './themeRuntime.js';
import { mixRgb } from './theme.js';
import { VISUALIZER_GAIN_EVENT, clampVisualizerGain, getVisualizerGain } from './visualizerSettings.js';

export const sampleSpectrumFrequency = (spectrum, sampleRate, fftSize, frequency) => {
    if (!spectrum.length) return 0;
    const bin = frequency * fftSize / sampleRate;
    const lower = Math.max(0, Math.min(spectrum.length - 1, Math.floor(bin)));
    const upper = Math.min(spectrum.length - 1, lower + 1);
    const mix = bin - Math.floor(bin);
    return spectrum[lower] + (spectrum[upper] - spectrum[lower]) * mix;
};

export const logFrequencyPosition = (position, minFrequency = 45, maxFrequency = 16000) => (
    minFrequency * Math.pow(maxFrequency / minFrequency, position)
);

/**
 * AnalyserNode 使用 -100..-6 dB 映射到 0..255。
 * 还原线性幅度以真实反映物理声压动态（动态范围达 ~10 倍）。
 */
// analyser 的 dB 窗必须与 audioGraph 里设置的一致，否则换算出来的线性幅度是错的
const ANALYSER_MIN_DB = -100;
export const ANALYSER_MAX_DB = -6;
const BYTE_TO_AMP = (() => {
    const table = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
        table[i] = Math.pow(10, (ANALYSER_MIN_DB + (i / 255) * (ANALYSER_MAX_DB - ANALYSER_MIN_DB)) / 20);
    }
    return table;
})();

/**
 * A 加权（IEC 61672-1）幅度修正，回传 dB。
 *
 * 人耳对低频不敏感，而 FFT 里低音天生能量最大——不加权的话低音一枝独秀，
 * 环会随鼓点乱甩。这里把 20~200 Hz 压下去、1~4 kHz 略微抬起，得到的是
 * 「听起来多响」而不是「测起来多大」。
 *
 * @param {number} hz 频率
 * @returns {number} 相对 1 kHz 的增益（dB，1 kHz 为 0）
 */
export const aWeightingDb = (hz) => {
    if (!(hz > 0)) return 0;
    const f2 = hz * hz;
    const ra = (12194 ** 2 * f2 * f2) / (
        (f2 + 20.6 ** 2) *
        Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) *
        (f2 + 12194 ** 2)
    );
    // 归一化到 1 kHz = 1（注意 f⁴，1 kHz 处是 1e12，漏了会让参考值小六个数量级）
    const ref = (12194 ** 2 * 1e12) / ((1e6 + 20.6 ** 2) * Math.sqrt((1e6 + 107.7 ** 2) * (1e6 + 737.9 ** 2)) * (1e6 + 12194 ** 2));
    // 上限 0 dB：A 加权在 2~4 kHz 会略高于 1 kHz，抬得不多就不放大。
    return Math.min(0, 20 * Math.log10(ra / ref));
};

/** 线性增益版本（1 表示不增不减）。 */
export const aWeightingGain = (hz) => Math.pow(10, aWeightingDb(hz) / 20);

/**
 * 频段加权 dB 表：A 加权形状再叠一条低频台面。
 *
 * 标准 A 加权在 40 Hz 压掉 34 dB。这个量级本来是要「等响」，但环的驱动振幅
 * 也走同一条曲线，40 Hz 与 4 kHz 的驱动就差 30 dB——即使用分段增益补，低音环
 * 依然几乎不动、中高音环被顶死。所以另开一张表：形状跟 A 加权同向（低频最低），
 * 但压得更浅，并给次低频一段台面，让三个环都有可见的动态。
 *
 * 数值按倍频程给点，中间线性内插；kHz 以上略抬一点点，符合 A 加权的走向。
 */
const WEIGHT_POINTS = [
    [20, -4], [40, -6], [80, -8], [160, -6], [250, -4],
    [500, -1], [1000, 0], [2000, 1], [4000, 2], [8000, 1], [16000, -4]
];
const weightTable = (() => {
    const maxHz = WEIGHT_POINTS[WEIGHT_POINTS.length - 1][0];
    const table = new Float32Array(maxHz + 2);
    for (let i = 1; i <= maxHz; i++) {
        let k = 0;
        while (k < WEIGHT_POINTS.length - 2 && WEIGHT_POINTS[k + 1][0] < i) k++;
        const [f0, d0] = WEIGHT_POINTS[k];
        const [f1, d1] = WEIGHT_POINTS[k + 1];
        const t = Math.min(1, Math.max(0, (i - f0) / (f1 - f0)));
        table[i] = d0 + (d1 - d0) * t;
    }
    table[maxHz + 1] = WEIGHT_POINTS[WEIGHT_POINTS.length - 1][1];
    return table;
})();

/** 频段加权增益（线性）。kHz 段与台面见 WEIGHT_POINTS。 */
export const bandWeightGain = (hz) => {
    if (!(hz > 0)) return 1;
    const i = Math.min(weightTable.length - 1, Math.round(hz));
    return Math.pow(10, weightTable[i] / 20);
};

/**
 * 低于这个 byte 值视为「该格没有内容」（约 −70 dB）。
 * 没有门槛的话，1 kHz 纯音也会被低音段 41 格 −100 dB 的地板噪声算出一截反应。
 */
const SILENT_BYTE = 81;

/** 某频段内按频率加权的典型能量（RMS over 有内容的格）。 */
const bandRms = (spectrum, sampleRate, fftSize, fLow, fHigh, weightFn) => {
    if (!spectrum?.length) return 0;
    const binHz = sampleRate / fftSize;
    const low = Math.max(1, Math.floor(fLow / binHz));
    const high = Math.min(spectrum.length - 1, Math.ceil(fHigh / binHz));
    if (high < low) return 0;
    let sq = 0;
    let active = 0;
    for (let i = low; i <= high; i++) {
        if (spectrum[i] <= SILENT_BYTE) continue;
        const amp = BYTE_TO_AMP[spectrum[i]] * weightFn(i * binHz);
        sq += amp * amp;
        active++;
    }
    // 能量平均，且只除有内容的格：
    // 除以整段宽度的话，一个格有能量、其余 40 格空着会被摊薄 40 倍（1 kHz 纯音推动低音环的成因）；
    // 改除有内容的格数后，纯音与整段铺满的低音得到同一量级的「典型能量」。
    return Math.sqrt(sq / Math.max(1, active));
};

/**
 * 把某频段的加权能量做软饱和。
 *
 * @param {number} gain 用户增益（在归一化之后乘，保持单调）
 * @param {number} ref 该频段的长期基准（AGC 的下限）
 * @returns {number} 0..1
 */
export const bandLevel = (spectrum, sampleRate, fftSize, fLow, fHigh, gain = 1, ref = 1) => {
    const raw = bandRms(spectrum, sampleRate, fftSize, fLow, fHigh, bandWeightGain);
    return Math.min(BAND_CAP, Math.tanh((raw / Math.max(1e-9, ref)) * gain));
};

/** 加权总能量（供响度跟踪，用真 A 加权）。 */
export const weightedBandEnergy = (spectrum, sampleRate, fftSize, fLow, fHigh) =>
    bandRms(spectrum, sampleRate, fftSize, fLow, fHigh, aWeightingGain);

/**
 * 三分频频段。上界不是随手切的：低音止于 250 Hz（6.5" 低音在 36 Hz 调谐、
 * 200 Hz 以上已交给中音），中音 250 Hz~2.5 kHz，高音 2.5 kHz 以上。
 */
export const BANDS = {
    low: [20, 250],
    mid: [250, 2500],
    high: [2500, 16000]
};
const BAND_CAP = 0.96;
// 每段自己的长期基准相对该段瞬时值保持的倍数：约 1.6 表示「比平时响六成」就到顶。
const BAND_REF = 1.6;
const BAND_FLOOR_TAU = 6;

/**
 * 频带统计（线性幅度）：供右下角音频遥测使用。
 */
export const spectrumStats = (spectrum, sampleRate, fftSize, fLow, fHigh) => {
    const binHz = sampleRate / fftSize;
    const low = Math.max(0, Math.floor(fLow / binHz));
    const high = Math.min(spectrum.length - 1, Math.ceil(fHigh / binHz));
    if (high < low) return { mean: 0, peak: 0, rms: 0, clip: false };
    let sum = 0;
    let peak = 0;
    let sq = 0;
    let clip = false;
    for (let i = low; i <= high; i++) {
        const amp = BYTE_TO_AMP[spectrum[i]];
        sum += amp;
        sq += amp * amp;
        if (amp > peak) peak = amp;
        if (spectrum[i] === 255) clip = true;
    }
    const n = high - low + 1;
    return { mean: sum / n, peak, rms: Math.sqrt(sq / n), clip };
};

/**
 * 指定频带的线性能量（0..1）。
 * 支持动态增益与软饱和压缩。
 */
export const spectrumBandEnergy = (spectrum, sampleRate, fftSize, fLow, fHigh, gain = 60) => {
    if (!spectrum?.length) return 0;
    const binHz = sampleRate / fftSize;
    const low = Math.max(0, Math.floor(fLow / binHz));
    const high = Math.min(spectrum.length - 1, Math.ceil(fHigh / binHz));
    if (high < low) return 0;
    let sum = 0;
    let peak = 0;
    for (let i = low; i <= high; i++) {
        const amp = BYTE_TO_AMP[spectrum[i]];
        sum += amp;
        if (amp > peak) peak = amp;
    }
    const raw = (sum / (high - low + 1)) * 0.5 + peak * 0.5;
    return gain === 1 ? raw : Math.min(1, raw * gain);
};

// 12 分度方位角微刻度查找表（每 30° 一点，预计算，零每帧对象分配）
const AZIMUTH_DIVS = 12;
const AZIMUTH_COS = new Float32Array(AZIMUTH_DIVS);
const AZIMUTH_SIN = new Float32Array(AZIMUTH_DIVS);
for (let i = 0; i < AZIMUTH_DIVS; i++) {
    const a = (i / AZIMUTH_DIVS) * Math.PI * 2;
    AZIMUTH_COS[i] = Math.cos(a);
    AZIMUTH_SIN[i] = Math.sin(a);
}

/**
 * 指定频带的主频估计（峰值 bin + 抛物线插值）。
 *
 * 驱动相位要的是「这一下低音大概有多低」。2048 点 FFT 在 28~85 Hz 只有两三个
 * bin，算能量质心会糊成一片（70 Hz 会被算成 43 Hz）；改取峰值再用相邻三点
 * 抛物线插值，能拿到亚 bin 精度，也是音高检测的常规做法。
 * 能量不足时回传 null，让调用方保持原频率。
 */
export const bandPitch = (spectrum, sampleRate, fftSize, fLow, fHigh, minLevel = 40) => {
    if (!spectrum?.length) return null;
    const binHz = sampleRate / fftSize;
    const low = Math.max(1, Math.floor(fLow / binHz));
    const high = Math.min(spectrum.length - 2, Math.ceil(fHigh / binHz));
    if (high < low) return null;

    let peak = low;
    for (let i = low; i <= high; i++) if (spectrum[i] > spectrum[peak]) peak = i;
    // 门槛用原始字节：analyser 的 byte 值本来就对数压缩，换回线性幅度再比会差一个数量级
    if (spectrum[peak] < minLevel) return null;

    // 抛物线插值：三点 y = a x² + b x + c 的顶點在 x = 0.5(y-₁ - y+₁)/(y-₁ - 2y₀ + y+₁)
    const left = spectrum[peak - 1];
    const mid = spectrum[peak];
    const right = spectrum[peak + 1];
    const denom = left - 2 * mid + right;
    const shift = denom === 0 ? 0 : Math.max(-0.5, Math.min(0.5, 0.5 * (left - right) / denom));
    return (peak + shift) * binHz;
};

/**
 * 贝塞尔一类函数 J_m(x) 的快速级数展开（针对圆形膜本征模态 m=0,1,2,3）。
 * 真实圆膜振动方程的本征解即 J_m(k_mn * r) * cos(m * theta)。
 */
export function besselJ(m, x) {
    const half = x * 0.5;
    let term = 1;
    for (let i = 1; i <= m; i++) term *= half / i;
    let sum = term;
    const halfSq = -half * half;
    for (let k = 1; k < 14; k++) {
        term *= halfSq / (k * (m + k));
        sum += term;
        if (Math.abs(term) < 1e-7) break;
    }
    return sum;
}

/**
 * 精密物理声学辐射场可视化器
 *
 * 核心升级：
 * 1. 真实 AC 交流驱动：根据实时检测到的次低频基频（28~85Hz），以正弦交流力驱动物理 ODE，
 *    解决持续 sub-bass 和高响度下由于 DC 闭锁导致的“圆环静止”现象；
 * 2. 自适应软压缩 AGC（Crest-Factor AGC & Tanh Saturation）：废除固定增益硬削顶，
 *    高响度下依然保持层次丰富、永不封顶的微动态；
 * 3. 动态位移范围提升 2.5 倍（Woofer: 20 -> 56, Radiator: 22 -> 64），并引入动态体积守恒（拉伸自然细化）；
 * 4. 连续外向声压波前扩散（Traveling Wavefront Field）：即使在持续长音下，波前仍自然向外涌动扩散；
 * 5. 实验室级校准光栅与方位准星（Calibrated Graticule）：声波穿过时共鸣点亮；
 * 6. 物理扬声器悬边（Surround Roll）：紧密锚定封面并随音盆与气压真实形变。
 */
export class AudioVisualizer {
    static EASE_SLOW = 0.05;
    static EASE_FAST = 0.09;
    static EASE_FALL = 0.16;
    static TIME_SCALE = 0.22;
    static SIM_HZ = 2400;
    static UNITS_PER_MM = 4.3; // 保留真实行程，但把屏幕映射收回克制范围
    static FLOW_RATE = 28;
    static BAND_GAIN = 60;
    static ENERGY_GAIN = 150;

    constructor() {
        this.canvas = null;
        this.ctx = null;
        this.width = 1200;
        this.height = 1200;
        this.center = 600;
        this.worldScale = 1;
        this.worldPerCss = 1;
        this.animationId = null;

        this.rippleTime = 0;
        this.wavefrontTravel = 0;
        this.smoothAlpha = 0.05;
        this.smoothWidthScale = 0.3;

        this.isPlaying = false;
        this.spectrum = new Uint8Array(0);
        this.sampleRate = 48000;
        this.fftSize = 2048;
        this.energy = 0;
        this.band = { low: 0, mid: 0, high: 0 };

        // 扬声器箱体双自由度物理系统（Dayton DCS165-4 + E150HE-PR）
        this.threeWay = deriveThreeWay();
        this.radState = createRadiatorState();
        this.simAcc = 0;
        this.pressure = 0;
        this.coneA = 0;

        // AC 交流驱动状态（消除持续低音下的 DC 停滞）
        this.fundFreq = this.threeWay.Fb || 36;
        this.subPhase = 0;
        // 慢速动态响度基准（自适应 AGC）
        this.slowLoudness = 0.08;
        // 各频带自己的长期基准（见 setSpectrum 第 3 步）
        this.bandRef = { low: 1e-6, mid: 1e-6, high: 1e-6 };

        // 瞬态撕裂故障模拟
        this.prevLowBand = 0;
        this.lowRiseMean = 0;
        this.glitchUntil = 0;
        this.lastGlitchAt = 0;
        this.glitchSlices = [];
        this.frameSlipPx = 0;
        this.holdUntil = 0;

        this.speedMultiplier = 1.0;
        this.widthMultiplier = 1.0;
        this.roughnessMultiplier = 1.0;
        this.visualGain = getVisualizerGain();
        this._gainHandler = null;

        // 4 道物理声学波前层（动态限幅 cap 大幅放宽 2.5 倍，兼具体积守恒发丝细化）：
        // 0: 被动辐射器（箱体次低频谐振，36 Hz，高冲程）
        // 1: 低音主活塞（声压加速度主波前，Hero 环）
        // 2: 中音（Bessel J1/J2 偶极与四极声学指向性叶瓣）
        // 3: 高音发丝层（极高频微细声学微扰）
        // lead：该环最多吃掉自己上限的多少。低频是主体、高音只是微颤，
        // 上限由环距统一决定后，仍要靠这个系数保住「低音领、中高音跟」的层次。
        this.rings = [
            { role: 'radiator', source: 'pr', radius: 420, baseWidth: 0.9, maxWidth: 7, speed: 0.012,
              offset: 0, drift: 0.014, fillAlpha: 0.024, edgeAlpha: 0.25, edgeWidth: 0.85,
              cap: 46, lead: 0.85, priority: 1, points: 96 },
            { role: 'woofer', source: 'woofer', radius: 350, baseWidth: 1.2, maxWidth: 13, speed: -0.014,
              offset: 0, drift: 0, fillAlpha: 0.06, edgeAlpha: 0.62, edgeWidth: 1.15,
              cap: 42, lead: 1, hot: 1, priority: 0, points: 120 },
            { role: 'mid', source: 'mid', radius: 280, baseWidth: 0.9, maxWidth: 8, speed: -0.017,
              offset: 1.7, drift: 0.022, fillAlpha: 0.024, edgeAlpha: 0.28, edgeWidth: 0.85,
              cap: 25, lead: 0.62, priority: 2, points: 96 },
            { role: 'tweeter', source: 'tweeter', radius: 210, baseWidth: 0.75, maxWidth: 4.5, speed: 0.020,
              offset: 2.6, drift: 0.030, fillAlpha: 0.016, edgeAlpha: 0.22, edgeWidth: 0.75,
              cap: 13, lead: 0.45, priority: 3, points: 80 }
        ];

        this.squareness = 0;
        this.coverSize = 0;
        this.innerRadius = 180;
        this.maxOuter = 564;
        this.radialSpan = 384;

        this._theme = null;
        this._themeHandler = null;
        this._washGrad = null;
        this._washEnergy = -1;
        this._coreGrad = null;
        this._corePulse = -1;
        this._pt = { x: 0, y: 0, w: 0 };
        this._dir = { x: 0, y: 0 };
    }

    mount(canvasElement) {
        this.unmount();
        this.canvas = canvasElement;
        this.ctx = this.canvas.getContext('2d', { alpha: true });
        this.fitResolution();
        if (typeof window !== 'undefined') {
            this._themeHandler = (e) => {
                const theme = e?.detail || getVisualTheme();
                this._theme = theme;
                this._washGrad = this._coreGrad = null;
            };
            window.addEventListener('music-party:theme-change', this._themeHandler);
            this._themeHandler();
            this._gainHandler = (e) => {
                this.setGain(e?.detail?.gain ?? getVisualizerGain());
            };
            window.addEventListener(VISUALIZER_GAIN_EVENT, this._gainHandler);
            this.setGain(getVisualizerGain());
        }
        this.startLoop();
    }

    unmount() {
        if (this._themeHandler && typeof window !== 'undefined') {
            window.removeEventListener('music-party:theme-change', this._themeHandler);
            this._themeHandler = null;
        }
        if (this._gainHandler && typeof window !== 'undefined') {
            window.removeEventListener(VISUALIZER_GAIN_EVENT, this._gainHandler);
            this._gainHandler = null;
        }
        if (this.animationId && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this.animationId);
            this.animationId = null;
        }
        this.canvas = null;
        this.ctx = null;
    }

    setGain(gain) {
        this.visualGain = clampVisualizerGain(gain);
    }

    setPlaying(isPlaying) {
        this.isPlaying = isPlaying;
    }

    fitResolution(maxResolution = 1000) {
        if (!this.canvas || !this.ctx) return;
        const cssSize = this.canvas.clientWidth || 0;
        if (!cssSize) return;
        const cap = Math.max(600, Number(maxResolution) || 1000);
        const target = Math.min(cap, Math.max(600, Math.round(cssSize * 1.5 / 4) * 4));
        this.worldPerCss = 1200 / cssSize;
        if (Math.abs(target - this.canvas.width) < 40) return;
        this.canvas.width = target;
        this.canvas.height = target;
        this.worldScale = target / 1200;
        this.width = 1200;
        this.height = 1200;
        this.center = 600;
        this._washGrad = null;
        this._coreGrad = null;
        this._washEnergy = -1;
        this._corePulse = -1;
    }

    makeGlitchSlices(amp = 1) {
        const count = 2 + Math.floor(Math.random() * 3);
        return Array.from({ length: count }, () => ({
            y: 0.06 + Math.random() * 0.86,
            h: 0.03 + Math.random() * 0.07,
            dx: (Math.random() < 0.5 ? -1 : 1) * (3 + Math.random() * 5) * amp
        }));
    }

    layoutRings(coverSize) {
        if (!this.canvas) return;
        this.customRings = false;
        const cssSize = this.canvas.clientWidth || 0;
        if (!cssSize) return;
        if (coverSize > 0) this.coverSize = coverSize;
        if (!this.coverSize) return;
        const worldPerCss = 1200 / cssSize;
        const halfDiag = this.coverSize * Math.SQRT1_2 * worldPerCss;

        const place = (gapCss, marginCss) => {
            const inner = halfDiag + gapCss * worldPerCss;
            const room = 600 - marginCss * worldPerCss - inner;
            const preferred = 48 * worldPerCss;
            const minimum = 14 * worldPerCss;
            let keep = this.rings.length;
            while (keep > 1 && room / (keep - 1) < minimum) keep--;
            if (room < 0) keep = 0;
            const step = keep > 1 ? Math.min(preferred, room / (keep - 1)) : 0;
            return { inner, keep, step, marginCss };
        };

        let plan = place(12, 16);
        if (!plan.keep) plan = place(6, 8);
        const { inner, keep, step, marginCss } = plan;

        this.innerRadius = inner;
        this.maxOuter = 600 - marginCss * worldPerCss;
        this.radialSpan = Math.max(20, this.maxOuter - this.innerRadius);

        const byPriority = [...this.rings].sort((a, b) => (a.priority || 0) - (b.priority || 0));
        const shown = new Set(byPriority.slice(0, keep));
        let slot = keep - 1;
        this.rings.forEach((ring) => {
            ring.visible = shown.has(ring);
            if (!ring.visible) return;
            ring.radius = inner + step * slot--;
            // 两道上限分开：位移吃环距的 30%（两道环各这么多，合计 60%，
            // 剩下 40% 是呼吸缝），线宽另有 maxWidth 管，两者单位不同不能混用。
            ring.spaceCap = Math.min(ring.cap, keep > 1 ? step * 0.30 : ring.cap);
            ring.lineCap = Math.min(
                ring.maxWidth * worldPerCss,
                keep > 1 ? step * 0.42 : ring.baseWidth * 1.8 * worldPerCss
            );
        });
    }

    /**
     * Lays out the 4 acoustic rings using explicit CSS radii (outermost -> innermost),
     * preserving the full physical ODE/Bessel/theme rendering pipeline with custom spacing.
     */
    layoutCustomRings(radiiCss) {
        if (!this.canvas || !Array.isArray(radiiCss) || radiiCss.length === 0) return;
        this.customRings = true;
        const cssSize = this.canvas.clientWidth || 0;
        if (!cssSize) return;
        const worldPerCss = 1200 / cssSize;
        this.worldPerCss = worldPerCss;

        const radiiWorld = radiiCss.map(r => Math.max(10, Number(r) || 0) * worldPerCss);
        this.innerRadius = Math.min(...radiiWorld);
        this.maxOuter = Math.max(...radiiWorld);
        this.radialSpan = Math.max(20, this.maxOuter - this.innerRadius);

        this.rings.forEach((ring, i) => {
            ring.visible = i < radiiWorld.length;
            if (!ring.visible) return;
            const r = radiiWorld[i];
            ring.radius = r;
            let nearestGap = Infinity;
            for (let j = 0; j < radiiWorld.length; j++) {
                if (j === i) continue;
                const gap = Math.abs(radiiWorld[j] - r);
                if (gap > 0 && gap < nearestGap) nearestGap = gap;
            }
            const safeGap = Number.isFinite(nearestGap) ? nearestGap : 40 * worldPerCss;
            ring.spaceCap = Math.min(ring.cap, safeGap * 0.30);
            ring.lineCap = Math.max(
                ring.baseWidth * 1.6 * worldPerCss,
                Math.min(ring.maxWidth * worldPerCss, safeGap * 0.42)
            );
        });
    }

    setSpectrum(payload) {
        this.spectrum = payload?.data || new Uint8Array(0);
        if (!this.spectrum.length) return;
        this.sampleRate = payload.sampleRate;
        this.fftSize = payload.fftSize;

        const now = performance.now();
        const dt = Math.min(0.1, Math.max(0.001, (now - (this._lastSpectrumAt || now)) / 1000));
        this._lastSpectrumAt = now;
        const approach = (prev, next, tau) => prev + (next - prev) * (1 - Math.exp(-dt / tau));

        // 1. 驱动频率：跟随实测低音音高，而不是永远钉在箱体调谐频率。
        //
        //    直接取 FFT 峰值会在基音/泛音之间跳，所以取低频段的能量质心，
        //    再用较慢的时间常数平滑（0.45 s）。仍夹在 28~85 Hz 的次低频内，
        //    只在低音真的有能量时才更新，其余时候保持上一个值。
        //    相位是累加的（subPhase += ω·h），换频率不会造成相位跳变。
        const pitch = bandPitch(this.spectrum, this.sampleRate, this.fftSize, 28, 85);
        if (pitch) {
            const target = Math.min(85, Math.max(28, pitch));
            this.fundFreq += (target - this.fundFreq) * (1 - Math.exp(-dt / 0.45));
        }

        // 2. 滚动环境响度追踪（Crest-Factor AGC）
        //
        // 总响度也走 A 加权：否则鼓一进来，慢速基线被低频拉走，中高频跟着塌。
        const g = this.visualGain;
        const total = weightedBandEnergy(this.spectrum, this.sampleRate, this.fftSize, 30, 16000);
        this.slowLoudness += (total - this.slowLoudness) * (1 - Math.exp(-dt / 1.6));
        const energyTarget = Math.tanh(Math.pow((total / Math.max(0.0006, this.slowLoudness * 1.7)) * g, 0.9));
        this.energy = approach(this.energy, energyTarget, energyTarget > this.energy ? 0.023 : 0.044);

        // 3. 频带包络：每段一个长期基准，各自归一。
        //
        // 原来是三段共用一个全局基准。慢歌的段落里低音常常整段没有（或只有一点点），
        // 全局基准被中高音撑着，低音那格分子几乎是零、分母却不小，环就一直趴着不动。
        // 分段基准之后，每段只跟自己比，安静的低音一有内容就能立起来。
        const bandLevels = {};
        for (const key of Object.keys(BANDS)) {
            const [fLow, fHigh] = BANDS[key];
            const raw = bandRms(this.spectrum, this.sampleRate, this.fftSize, fLow, fHigh, bandWeightGain);
            // 基准取瞬时值的峰值包络：快跟、慢落，缺内容时降到下限而不是停在上次的峰值，
            // 否则一段低音结束后的下一段会先哑好几秒。
            const floor = this.bandRef[key];
            const nextFloor = Math.max(raw, floor * Math.exp(-dt / BAND_FLOOR_TAU), 1e-6);
            this.bandRef[key] = nextFloor;
            bandLevels[key] = Math.min(BAND_CAP, Math.tanh((raw / (nextFloor * BAND_REF)) * g));
        }
        const follow = (prev, next) => approach(prev, next, next > prev ? 0.020 : 0.080);
        this.band = {
            low: follow(this.band.low, bandLevels.low),
            mid: follow(this.band.mid, bandLevels.mid),
            high: follow(this.band.high, bandLevels.high)
        };
    }

    shapeDirection(angle) {
        const dir = this._dir;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const mix = this.squareness;
        if (mix < 0.02) {
            dir.x = cos;
            dir.y = sin;
            return dir;
        }
        const SQUIRCLE_N = 3.2;
        const shapeX = Math.sign(cos) * Math.pow(Math.abs(cos), 2 / SQUIRCLE_N);
        const shapeY = Math.sign(sin) * Math.pow(Math.abs(sin), 2 / SQUIRCLE_N);
        dir.x = cos + (shapeX - cos) * mix;
        dir.y = sin + (shapeY - sin) * mix;
        return dir;
    }

    getStatus() {
        return {
            intensity: this.speedMultiplier.toFixed(2),
            rings: this.rings.length,
            active: this.isPlaying,
            alpha: this.smoothAlpha.toFixed(2)
        };
    }

    hold(ms = 110) {
        this.holdUntil = Math.max(this.holdUntil, performance.now() + ms);
    }

    impulse() {
        this.speedMultiplier = 2.8;
        this.widthMultiplier = 1.35;
        this.roughnessMultiplier = 1.15;
    }

    startLoop() {
        const MIN_FRAME_MS = 1000 / 60 - 0.2;
        let lastDraw = performance.now();
        const loop = (now) => {
            if (!this.canvas || !this.ctx) return;
            const t = typeof now === 'number' ? now : performance.now();
            if (t < this.holdUntil) {
                if (typeof requestAnimationFrame === 'function') {
                    this.animationId = requestAnimationFrame(loop);
                }
                return;
            }
            const gapMs = t - lastDraw;
            if (gapMs > 50 && gapMs < 2000 && typeof document !== 'undefined'
                && document.visibilityState === 'visible') {
                this.frameSlipPx = (Math.random() < 0.5 ? -1 : 1) * (1 + 2 * (1 - fidelity.update()));
                fidelity.noteFrameSlip(t);
            }
            if (t - lastDraw < MIN_FRAME_MS) {
                if (typeof requestAnimationFrame === 'function') {
                    this.animationId = requestAnimationFrame(loop);
                }
                return;
            }
            const dt = Math.min(1 / 30, Math.max(1 / 240, (t - lastDraw) / 1000));
            lastDraw = t;
            this.draw(dt);
            if (typeof requestAnimationFrame === 'function') {
                this.animationId = requestAnimationFrame(loop);
            }
        };
        if (typeof requestAnimationFrame === 'function') {
            loop();
        }
    }

    /**
     * 绘制实验室级声学光栅与极坐标微刻度（Dieter Rams / Tektronix 示波器美学）。
     * 在暗室中作为仪器的静置基准，当声压波前经过时，沿途的方位角刻度被共鸣点亮。
     */
    drawGraticule(ctx, center, inner, maxOuter, presence, theme) {
        const span = maxOuter - inner;
        // 沉浸模式已经按封面给出四条环，再叠三条固定半径的虚线参考圆，
        // 就变成「四道实线夹着几道虚线」的双线。那里只留方位刻度。
        const drawCircles = !this.customRings;
        if (span < 40) return;
        const r1 = inner + span * 0.28;
        const r2 = inner + span * 0.62;
        const r3 = inner + span * 0.95;
        const rings = [r1, r2, r3];

        const [ar, ag, ab] = theme.accent;
        const energyBoost = this.energy * 0.35 + (this.coneA ? Math.min(0.3, Math.abs(this.coneA) * 0.005) : 0);

        ctx.save();
        ctx.lineWidth = Math.max(0.6, 0.75 * (this.worldPerCss || 1));

        for (let idx = 0; idx < rings.length; idx++) {
            const r = rings[idx];
            // 极细微虚线参考圆
            const circleAlpha = (0.05 + idx * 0.02 + energyBoost * 0.12) * presence;
            if (drawCircles) {
                ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, ${circleAlpha.toFixed(4)})`;
                ctx.setLineDash([2 * (this.worldPerCss || 1), 6 * (this.worldPerCss || 1)]);
                ctx.beginPath();
                ctx.arc(center, center, r, 0, Math.PI * 2);
                ctx.stroke();
            }

            // 12 分度方位角刻度短线（30° 一点）
            ctx.setLineDash([]);
            const tickLen = (idx === 1 ? 5 : 3.5) * (this.worldPerCss || 1);
            for (let i = 0; i < AZIMUTH_DIVS; i++) {
                const isCardinal = (i % 3 === 0);
                const tickAlpha = (isCardinal ? 0.16 + energyBoost * 0.45 : 0.08 + energyBoost * 0.25) * presence;
                ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, ${tickAlpha.toFixed(4)})`;

                const cos = AZIMUTH_COS[i];
                const sin = AZIMUTH_SIN[i];
                const rIn = r - tickLen * 0.5;
                const rOut = r + tickLen * 0.5;

                ctx.beginPath();
                ctx.moveTo(center + cos * rIn, center + sin * rIn);
                ctx.lineTo(center + cos * rOut, center + sin * rOut);
                ctx.stroke();
            }
        }
        ctx.restore();
    }

    /**
     * 扬声器物理悬边（Surround Roll）：
     * 紧密锚定在封面外围，将矩形封面与外部声学场通过物理弹性折环机械耦合。
     * 行程 xw（米）推动折环径向膨胀，气箱气压（pBox）调节悬边张力。
     */
    drawSurroundRoll(ctx, center, inner, presence, xw, pBox, theme) {
        if (!inner) return;
        ctx.save();
        const excursionOffset = xw * 1000 * AudioVisualizer.UNITS_PER_MM * 0.55;
        const pressureTighten = Math.min(1.5, Math.abs(pBox) / (this.threeWay.pRefPa || 1));
        const rollRadius = inner + excursionOffset;

        const [ar, ag, ab] = theme.accent;
        const [gr, gg, gb] = theme.glow;
        const rollAlpha = (0.14 + Math.min(0.24, Math.abs(xw) * 80)) * presence;

        // 悬边外脊线（高张力发丝线）
        ctx.lineWidth = Math.max(0.85, (1.15 - pressureTighten * 0.2) * (this.worldPerCss || 1));
        ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, ${rollAlpha.toFixed(3)})`;
        ctx.beginPath();
        const count = 72;
        for (let i = 0; i <= count; i++) {
            const angle = (i / count) * Math.PI * 2;
            const dir = this.shapeDirection(angle);
            const cornerStiff = 1 + 0.04 * Math.cos(angle * 4);
            const px = center + dir.x * rollRadius * cornerStiff;
            const py = center + dir.y * rollRadius * cornerStiff;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.stroke();

        // 悬边内凹折阴影轮廓
        const innerValley = Math.max(inner * 0.85, rollRadius - 3.5 * (this.worldPerCss || 1));
        ctx.lineWidth = Math.max(0.5, 0.7 * (this.worldPerCss || 1));
        ctx.strokeStyle = `rgba(${gr}, ${gg}, ${gb}, ${(rollAlpha * 0.45).toFixed(3)})`;
        ctx.beginPath();
        for (let i = 0; i <= count; i++) {
            const angle = (i / count) * Math.PI * 2;
            const dir = this.shapeDirection(angle);
            const px = center + dir.x * innerValley;
            const py = center + dir.y * innerValley;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
    }

    draw(dt = 1 / 60) {
        const { ctx, center } = this;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        ctx.setTransform(this.worldScale, 0, 0, this.worldScale, 0, 0);

        const decayFactor = 0.005;
        this.speedMultiplier += (1.0 - this.speedMultiplier) * decayFactor;
        this.widthMultiplier += (1.0 - this.widthMultiplier) * decayFactor;
        this.roughnessMultiplier += (1.0 - this.roughnessMultiplier) * decayFactor;

        // 1. 状态计算与平滑过渡
        const targetAlpha = this.isPlaying ? 1 : 0.18;
        const targetWidthScale = this.isPlaying ? 1.0 : 0.3;
        this.smoothAlpha += (targetAlpha - this.smoothAlpha) * AudioVisualizer.EASE_SLOW;
        this.smoothWidthScale += (targetWidthScale - this.smoothWidthScale) * AudioVisualizer.EASE_SLOW;

        // 2. 真实 AC 交流驱动双自由度物理系统
        //
        // 为什么不能直接用固定力：二自由度系统在调谐点附近音盆几乎不动（被振膜顶住），
        // 36 Hz 的音盆位移只有 28 Hz 的三十分之一。包络恒定时固定力会让环在 36 Hz 静住、
        // 在 28 Hz 爆冲。改成「按包络要声压、按 Xmax 限流」之后，
        // 输出频率响应就是这只小箱体真实的样子。
        const g = this.visualGain;
        const driveBoost = Math.pow(g, 0.5);
        const timeScale = AudioVisualizer.TIME_SCALE;
        this.simAcc += dt * timeScale;
        const h = 1 / AudioVisualizer.SIM_HZ;
        let guard = 0;
        const omega = 2 * Math.PI * this.fundFreq;
        // 包络决定要多响，driveForLevel 再按 Xmax 把力夹住：
        // 小音量时频率响应是平的，大音量时深潜的低音先撞限位、被压回去。
        const forcePeak = this.isPlaying ? driveForLevel(this.band.low, omega, this.threeWay) : 0;

        while (this.simAcc >= h && guard++ < 240) {
            this.subPhase += omega * h;
            if (this.subPhase > 2 * Math.PI) this.subPhase -= 2 * Math.PI;
            const forceW = forcePeak * Math.cos(this.subPhase);
            this.radState = stepRadiator(this.radState, forceW, h, this.threeWay);
            this.simAcc -= h;
        }
        this.pressure = boxPressure(this.radState, this.threeWay);
        this.coneA = coneAccel(this.radState, forcePeak * Math.cos(this.subPhase), this.threeWay);

        const xw = this.radState.xw;
        const xr = this.radState.xr;
        const xm = this.isPlaying ? staticExcursion(this.threeWay.mid, this.threeWay, this.band.mid * driveBoost) : 0;
        const xt = this.isPlaying ? staticExcursion(this.threeWay.tweeter, this.threeWay, this.band.high * driveBoost) : 0;

        // 瞬态撕裂
        if (this.isPlaying) {
            const now = performance.now();
            const rise = this.band.low - this.prevLowBand;
            this.lowRiseMean += (Math.max(0, rise) - this.lowRiseMean) * (1 - Math.exp(-dt / 0.5));
            const onsetThreshold = Math.max(0.02, this.lowRiseMean * 1.6);
            if (rise > onsetThreshold && now - this.lastGlitchAt > 620) {
                this.lastGlitchAt = now;
                this.glitchUntil = now + 110;
                this.glitchSlices = this.makeGlitchSlices(fidelity.amplify());
            }
        }
        this.prevLowBand = this.band.low;

        // 时间步进与外向行波位移推进
        this.rippleTime += dt * AudioVisualizer.FLOW_RATE * this.speedMultiplier;
        this.wavefrontTravel += dt * (8 + 11 * this.energy);

        if (this.smoothAlpha < 0.01) return;

        // 掉帧水平错位微偏
        ctx.save();
        if (this.frameSlipPx) {
            ctx.translate(this.frameSlipPx, 0);
            this.frameSlipPx = 0;
        }

        // 超椭圆形态趋近
        const squareTarget = this.isPlaying
            ? Math.min(0.18, (this.speedMultiplier - 1) * 0.12)
            : 0;
        this.squareness += (squareTarget - this.squareness) * AudioVisualizer.EASE_SLOW;

        const theme = this._theme || getVisualTheme();
        const [ar, ag, ab] = theme.accent;
        const accentRgb = theme.accent.join(',');
        const presence = Math.min(1, this.smoothAlpha);

        // --- 3. 中心声压辐射场渐变 ---
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const maxField = this.center * 0.92;
        const aRef = (this.threeWay.xRefMm.woofer / 1000)
            * (2 * Math.PI * this.threeWay.wooferInBox) ** 2;
        const bassPulse = Math.max(0, Math.min(1,
            Math.max(Math.abs(xw) * 280, Math.abs(this.coneA) / aRef * 0.7)));

        if (this._washGrad === null || Math.abs(this.energy - this._washEnergy) > 0.02) {
            const washRadius = Math.min(maxField, 275 + this.energy * 95);
            const washAlpha = this.isPlaying ? 0.016 + this.energy * 0.034 : 0.006;
            this._washGrad = ctx.createRadialGradient(center, center, this.center * 0.16, center, center, washRadius);
            this._washGrad.addColorStop(0, `rgba(${accentRgb}, ${washAlpha.toFixed(4)})`);
            this._washGrad.addColorStop(0.55, `rgba(${accentRgb}, ${(washAlpha * 0.4).toFixed(4)})`);
            this._washGrad.addColorStop(1, `rgba(${accentRgb}, 0)`);
            this._washRadius = washRadius;
            this._washEnergy = this.energy;
        }
        ctx.fillStyle = this._washGrad;
        ctx.beginPath();
        ctx.arc(center, center, this._washRadius, 0, Math.PI * 2);
        ctx.fill();

        if (this._coreGrad === null || Math.abs(bassPulse - this._corePulse) > 0.015) {
            const coreRadius = Math.min(maxField, 108 + bassPulse * 95 + this.energy * 36);
            const coreAlpha = this.isPlaying ? 0.016 + bassPulse * 0.068 : 0.008;
            this._coreGrad = ctx.createRadialGradient(center, center, 10, center, center, coreRadius);
            this._coreGrad.addColorStop(0, `rgba(${theme.glow.join(',')}, ${coreAlpha.toFixed(4)})`);
            this._coreGrad.addColorStop(0.45, `rgba(${accentRgb}, ${(coreAlpha * 0.45).toFixed(4)})`);
            this._coreGrad.addColorStop(1, `rgba(${accentRgb}, 0)`);
            this._coreRadius = coreRadius;
            this._corePulse = bassPulse;
        }
        ctx.fillStyle = this._coreGrad;
        ctx.beginPath();
        ctx.arc(center, center, this._coreRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // --- 4. 实验室极坐标微标尺（Graticule）---
        this.drawGraticule(ctx, center, this.innerRadius, this.maxOuter, presence, theme);

        // --- 5. 扬声器折环悬边（Surround Roll）---
        this.drawSurroundRoll(ctx, center, this.innerRadius, presence, xw, this.pressure, theme);

        // --- 6. 物理波前场（贝塞尔膜振动模态 + 真实行波声场向外扩散）---
        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        const span = this.radialSpan;
        const inner = this.innerRadius;

        this.rings.forEach((ring) => {
            if (ring.visible === false) return;
            ctx.beginPath();
            const count = ring.points || 96;

            const drive = ring.source === 'woofer' ? xw
                : ring.source === 'pr' ? xr
                    : ring.source === 'mid' ? xm : xt;
            const mm = drive * 1000;
            const flowPhase = this.rippleTime * ring.drift;

            // 径向位置与柱面波物理衰减（只作用于亮度，不作用于行程：
            // 行程按环距上限走，再乘 1/√r 的话外圈会被缩得几乎不动）。
            const normR = Math.max(0.05, Math.min(0.95, (ring.radius - inner) / span));
            const attenuation = Math.max(0.24, 1 / Math.sqrt(1 + normR * 2.5));
            // 相位随半径错开：同相时四道环一起外扩、一起收缩，看起来像整组在呼吸、
            // 细线还会在中段叠在一起。错开一点就成了向外传播的波。
            const phaseDelay = normR * 2.2;

            // 位移上限：与邻环间距的 30%（见 layoutRings）。四道环摆在哪由版面决定，
            // 间距窄的地方固定几十像素的行程必然撞在一起。
            const effCap = ring.spaceCap * (ring.lead ?? 1);

            // 行程：驱动量换成「相对 Xmax 的行程」，开方后提升小位移的可读性，
            // 再按各自 lead 比例给到上限（低音领、中音跟、高音只微颤）。
            // 中高音给一点台面，免得包络一小环就冻住。
            const floorAmp = ring.source === 'woofer' || ring.source === 'pr' ? 0 : 0.1;
            const xMaxMm = ring.source === 'pr' ? XMAX.radiator * 1000 : XMAX.woofer * 1000;
            const amp = (floorAmp + (1 - floorAmp) * Math.sqrt(Math.min(1.6, Math.abs(mm) / xMaxMm)))
                * Math.sign(mm || 1);

            // 行波连续向外扩散波动量（消除持续音下的静态停滞）
            const wavePropagation = Math.sin(this.wavefrontTravel * 0.045 - normR * Math.PI * 3.5) * (amp * effCap * 0.18);

            // 基于物理单体的贝塞尔模态位移函数（膜上各点的空间分布，幅度归一到 1）
            const modalDisplacement = (angle) => {
                const shape = (() => {
                    if (ring.source === 'woofer') {
                        // 低音主活塞：J0 纯径向呼吸冲程 + 偶极展宽
                        const j0 = besselJ(0, 2.4048 * normR) * Math.cos(phaseDelay * 0.6);
                        return j0 + 0.22 * Math.cos(angle * 2 - flowPhase - phaseDelay);
                    }
                    if (ring.source === 'pr') {
                        // 被动辐射器：箱体调谐附近的超大冲程（相位比低音盆慢）
                        return besselJ(0, 2.4048 * normR) * Math.cos(phaseDelay * 0.6 + 0.35);
                    }
                    if (ring.source === 'mid') {
                        // 中音：J1 偶极与 J2 四极旋转模态
                        const j1 = besselJ(1, 3.8317 * normR) * Math.cos(angle + flowPhase - phaseDelay);
                        const j2 = 0.5 * besselJ(2, 5.1356 * normR) * Math.cos(angle * 2 - flowPhase * 1.5 - phaseDelay);
                        return j1 + j2;
                    }
                    // 高音发丝层：高频谐波微颤
                    return 0.6 * Math.cos(angle * 6 - flowPhase * 2.2)
                        + 0.4 * Math.cos(angle * 8 + flowPhase * 3.1);
                })();
                const disp = shape * amp * effCap + wavePropagation;
                return Math.max(-effCap, Math.min(effCap, disp));
            };

            const pt = this._pt;
            const point = (i, isOuter) => {
                const angle = (i / count) * Math.PI * 2;
                const dir = this.shapeDirection(angle);
                pt.x = dir.x;
                pt.y = dir.y;

                const disp = modalDisplacement(angle);
                // 动态体积守恒：位移越大，线宽自然微收，保持发丝级优雅
                const stretch = 1 / (1 + 0.35 * Math.abs(disp) / (ring.cap || 1));
                // 0.45 而不是 0.9：让环保持细线，只在强瞬态时才短暂鼓起来
                const grow = Math.min(ring.lineCap - ring.baseWidth, Math.abs(mm) * 0.45);
                const halfW = (ring.baseWidth + Math.max(0, grow)) * (this.worldPerCss || 1) * 0.5 * stretch;
                const r = ring.radius + disp + (isOuter ? halfW : -halfW);
                return { x: center + dir.x * r, y: center + dir.y * r };
            };

            // 外轮廓
            for (let i = 0; i <= count; i++) {
                const p = point(i, true);
                if (i === 0) ctx.moveTo(p.x, p.y);
                else ctx.lineTo(p.x, p.y);
            }

            // 内轮廓
            for (let i = count; i >= 0; i--) {
                const p = point(i, false);
                ctx.lineTo(p.x, p.y);
            }
            ctx.closePath();

            // 柔和伴随声压场填充
            const boost = Math.max(0, Math.min(0.32, Math.abs(mm) * 0.08));
            const mix = Math.min(1, Math.max(0, Math.abs(mm) * 0.16)) * (ring.hot || 0);
            const fillBase = `rgba(${mixRgb(theme.accent, theme.glow, mix).join(',')}, `;
            const edgeBase = `rgba(${mixRgb(theme.hover, theme.glow, mix).join(',')}, `;

            const fillA = Math.min(0.46, (ring.fillAlpha + boost * 0.5) * presence * attenuation);
            ctx.fillStyle = `${fillBase}${fillA.toFixed(4)})`;
            ctx.fill();

            // 0.8px ~ 1.35px 发丝级矢量主波前线（Teenage Engineering / Braun 精度）
            const edgeA = Math.min(0.82, (ring.edgeAlpha + boost * 1.8) * presence * attenuation);
            ctx.strokeStyle = `${edgeBase}${edgeA.toFixed(4)})`;
            ctx.lineWidth = Math.max(0.65, ring.edgeWidth * (this.worldPerCss || 1));
            ctx.stroke();
        });
        ctx.restore();

        // 7. 瞬态踢点撕裂（datamosh 切片错位）
        if (performance.now() < this.glitchUntil && this.glitchSlices.length) {
            const w = this.canvas.width;
            const h = this.canvas.height;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            for (const slice of this.glitchSlices) {
                const sy = Math.max(0, Math.min(h - 2, Math.floor(slice.y * h)));
                const sh = Math.max(2, Math.floor(slice.h * h));
                const dx = Math.round(slice.dx);
                ctx.drawImage(this.canvas, 0, sy, w, sh, dx, sy, w, sh);
            }
            ctx.setTransform(this.worldScale, 0, 0, this.worldScale, 0, 0);
        }
        ctx.restore();
    }
}
