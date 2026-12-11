/**
 * 三分频箱体物理：低音（被动振膜双自由度）＋ 中音 ＋ 高音。
 *
 * 参数皆为真实器材级 SI 值（kg, m, N/m, Hz, A），故每一数字可复算、可验证；
 * 频率响应之相对量级不由人调，而由物理决定（见 xRefMm）。
 *
 * 物理出处（2026-10、2026-12 查考）：
 *  - jahonen《Electroacoustic modelling of the subwoofer enclosures》§4.7（WinISD 作者）：
 *    箱体＋被動振膜之機械阻抗等效電路；Kb = ρc²·Sd·Sr/Vb 之氣彈簧耦合法。
 *  - DrStef/Electroacoustics（notebook，對標 WinISD）：
 *    Kd = Mms·(2πfs)²、Rd = 2πfs·Mms/Qms、氣彈簧與懸掛並聯之箱內共振。
 *  - Jiang et al., Arch. Acoust. 42(4) 2017（doi:10.1515/aoa-2017-0078）：雙自由度振動理論。
 *  - Small《Passive-Radiator Loudspeaker Systems Part I: Analysis》JAES 21(8) 1973：
 *    被動振膜與通氣箱同構；調諧點以下振膜卸載、位移猛增，振膜線性體積位移
 *    至少要達驅動單體的兩倍。本模型照此關係校驗（見測試）。
 *  - 00aud 仿真器文件之範例（Dayton DCS165-4 ＋ E150HE-PR 於 10 L，Fb = 36 Hz）
 *    用作參數校驗：本模型由下方參數反得 Fb ≈ 36 Hz（見測試）。
 *
 * 低音（双自由度；两振膜皆外向为正）：
 *   Mw·Ẍw + Rw·Ẋw + (Kw + Kad)·Xw + Kab·Xr = Fw(t)
 *   Mr·Ẍr + Rr·Ẋr + (Kr + Kar)·Xr + Kab·Xw = 0
 *   Kad = ρc²Sd²/Vb, Kar = ρc²Sr²/Vb, Kab = ρc²Sd·Sr/Vb, 箱內氣壓 p = -ρc²(Sd·Xw + Sr·Xr)/Vb
 * 中音／高音（各自密閉箱，懸掛含箱體剛度）：準靜態懸掛響應 X = Bl·I·amp / K。
 *   說明：中高音自身共振（180Hz/900Hz）遠在視覺取樣之上，相位不可辨；
 *   對肉眼而言所見即其包絡。此式即「遠低於共振」之物理極限，非杜撰。
 *
 * 位移量级由固定驅動力算出，但「音樂多大聲」是各單體自己的頻帶包絡：
 * 驅動量由「想要的音盆位移」反推（driveForPeak），否則調諧頻率一變位移就亂跳
 * （36 Hz 只有 28 Hz 的二十分之一）；想要的位移再按 Xmax 軟壓縮（softLimit），
 * 深潛的低音因此停在線性行程，輸出也就跟著塌成調諧點那個深谷。
 */

const RHO_C2 = 1.2 * 343 ** 2; // ρc² ≈ 141,179 (N·m/… 声学)
const TAU = Math.PI * 2;

// ── 真實器材參數（代表性三分頻）────────────────────────────────────────
export const BOX = { Vb: 0.010 };                                              // 10 L
// Re：音圈直流電阻。電阻尼 Bl²/Re 是低音盆真正的阻尼來源，
// 只算機械阻尼（Qms = 4）的话音盆會在高頻段出現一個十幾 dB 的假共振峰。
export const WOOFER = { Mms: 0.013, fs: 43, Qms: 4.0, Qes: 0.42, Re: 3.2, Sd: 137e-4, Bl: 5.5 }; // 6.5" 低音
export const MID = { Mms: 0.004, fs: 180, Qms: 2.5, Qes: 0.55, Re: 3.4, Sd: 50e-4, Bl: 3.5 };    // 3" 中音
export const TWEETER = { Mms: 0.0004, fs: 900, Qms: 1.2, Qes: 0.6, Re: 3.6, Sd: 8e-4, Bl: 1.5 };  // 1" 高音
export const RADIATOR = { Mms: 0.090, fs: 25, Qms: 10, Sd: 130e-4 };                             // 5.25" 被動振膜

// 滿幅驅動電流（A）：Bl·I 即最大力——低音 5.5×2.5 ≈ 13.75 N（數十瓦級，現實）
export const DRIVE_CURRENT = 2.5;

/**
 * 線性行程上限（m，峰-峰的一半）。低音 6.5" 取 5 mm（Klippel 範例的 Xmax），
 * 被動振膜按 Small 1973 至少要有驅動單體的兩倍 → 11 mm。
 * 超過就是非線性區，可視化裡用軟壓縮收住，表現為「再往下潛也不更大了」。
 */
export const XMAX = { woofer: 0.005, radiator: 0.011 };

/** 調諧頻率下、包絡為 1 時的音盆峰值位移（m）。 */
export const SPL_REF_EXCURSION = 0.003;

const driverCoeffs = (d) => {
    const Rms = TAU * d.fs * d.Mms / d.Qms;
    // 音圈電阻反射到機械域的阻尼：Bl²/Re。被動振膜沒有音圈，電阻尼為 0。
    const Re = d.Re || Infinity;
    return {
        M: d.Mms,
        K: d.Mms * (TAU * d.fs) ** 2,
        R: Rms + (Number.isFinite(Re) ? d.Bl ** 2 / Re : 0),
        Rms,
        Bl: d.Bl,
        Sd: d.Sd,
        fs: d.fs
    };
};

/**
 * 低音盆穩態位移的解析解（m / N，|Xw| 對驅動力之比）。
 *
 * 低音是二自由度系統，直接解它的機械阻抗行列式：
 *   [Mw s² + Rw s + (Kw+Kad)   Kab        ] [Xw]   [F]
 *   [Kab                       Mr s² + Rr s + (Kr+Kar)] [Xr] = [0]
 *   Xw/F = Zrr / (Zww·Zrr − Kab²)
 * 調諧點以下音盆被振膜撐住、位移猛增，調諧點卸載到最小值，再往上按 12 dB/oct 掉，
 * 與 Small (1973) 的位移曲線一致；也因為有這條曲線，驅動頻率換了位移量级才對得上。
 */
export const coneTransfer = (s, p) => {
    // 频域里 s = jω，所以 s² = −ω²：质量项是「负」的实数部分，写错符号整条曲线会小一个数量级。
    const w2 = s * s;
    const zww = { re: p.woofer.K + p.Kad - p.woofer.M * w2, im: p.woofer.R * s };
    const zrr = { re: p.radiator.K + p.Kar - p.radiator.M * w2, im: p.radiator.R * s };
    // det = zww·zrr − Kab²
    const det = {
        re: zww.re * zrr.re - zww.im * zrr.im - p.Kab * p.Kab,
        im: zww.re * zrr.im + zww.im * zrr.re
    };
    const mag2 = det.re * det.re + det.im * det.im;
    return Math.sqrt((zrr.re * zrr.re + zrr.im * zrr.im) / mag2);
};

/** 滿幅驅動力（N）：Bl·I。 */
export const fullForce = (p) => p.woofer.Bl * p.current;

/**
 * 要讓音盆在頻率 ω 下震到「滿幅」，需要多大的正弦驅動力（N）。
 *
 * 位移本身與 ω 強相關（36 Hz 與 60 Hz 差數十倍），若不管頻率一律用同一個力，
 * 換個驅動頻率環就突然靜止或爆衝。改成乘上 |X(jω)| 把頻率響應除掉，
 * 包絡 0..1 才真的等於「這段音樂多大聲」。
 */
export const forcedAmplitude = (omega, p = deriveThreeWay()) =>
    fullForce(p) * coneTransfer(omega, p) * p.woofer.K;

/**
 * 要讓音盆峰值走到 peak（m），在頻率 ω 下需要多大的正弦驅動力（N）。
 * coneTransfer 是 |X/F|，直接除回去即可。
 */
export const driveForPeak = (peak, omega, p) => peak / coneTransfer(omega, p);

/**
 * 把「想要的音盆位移」按 Xmax 軟壓縮（tanh 過渡，永遠不過限）。
 * 深潛的低音想要 8 mm，實際只給到 5 mm 附近，輸出也就此打住。
 */
export const softLimit = (x, xmax) => xmax * Math.tanh(x / xmax);

/**
 * 在频率 ω 下，音盆最多还能走多远而不让任一片振膜超出 Xmax（m）。
 *
 * 振膜与音盆的位移比是固定的 |Xr/Xw| = Kab/|Zrr|，深潜时振膜先撞底——
 * 所以小箱体的极限从来不在音盆，而在振膜。取两者的较小值，撞底的那一只说了算。
 */
export const excursionLimit = (omega, p) => {
    const zrrRe = p.radiator.K + p.Kar - p.radiator.M * omega * omega;
    const zrrIm = p.radiator.R * omega;
    const zrrMag = Math.sqrt(zrrRe * zrrRe + zrrIm * zrrIm);
    return Math.min(XMAX.woofer, XMAX.radiator * zrrMag / p.Kab);
};

/**
 * 箱体总体积加速度对驱动力的比值（m³/s² 每 N）。
 *
 * 远场声压由两片振膜的体积加速度之和决定：A = Sd·a_w + Sr·a_r。
 * 只取音盆会漏掉振膜——调谐点上音盆几乎不动、输出全由振膜给，
 * 拿音盆加速度当声压，调谐点就会塌成一个假坑。
 */
export const outputTransfer = (omega, p) => {
    const w2 = omega * omega;
    const zww = { re: p.woofer.K + p.Kad - p.woofer.M * w2, im: p.woofer.R * omega };
    const zrr = { re: p.radiator.K + p.Kar - p.radiator.M * w2, im: p.radiator.R * omega };
    const det = {
        re: zww.re * zrr.re - zww.im * zrr.im - p.Kab * p.Kab,
        im: zww.re * zrr.im + zww.im * zrr.re
    };
    // A/F = ω²·(Sd·Zrr − Sr·Kab) / det
    const numRe = p.woofer.Sd * zrr.re - p.radiator.Sd * p.Kab;
    const numIm = p.woofer.Sd * zrr.im;
    return w2 * Math.hypot(numRe, numIm) / Math.hypot(det.re, det.im);
};

/**
 * 包络为 1 时的体积加速度基准（m³/s²）：在 30 Hz 把音盆推到 Xmax 的六成。
 *
 * 定标点要选在「频率响应开始下滑之前」：30 Hz 比调谐点高约 5 Hz，
 * 再往下就进入撞限位的区间。取六成而不是推满，是让重低音还有往上走的余地，
 * 否则 20~40 Hz 整段都会贴着限幅、听不出强弱。
 */
export const ACCEL_FULL = () => {
    const p = deriveThreeWay();
    const w = TAU * 30;
    return 0.6 * XMAX.woofer * outputTransfer(w, p) / coneTransfer(w, p);
};

/**
 * 给定包络（0..1）与频率，算出驱动力（N）。
 *
 * 先按包络要一个体积加速度（= 想要的响度），换算成力；再夹到「任一片振膜
 * 不超出 Xmax」的力上限。于是调谐点以上是平的，往下潜先撞限幅、
 * 输出随 12 dB/oct 掉——这正是小箱体的真实短板，而不是靠人调出来的曲线。
 */
export const driveForLevel = (amp, omega, p) => {
    const targetAccel = amp * ACCEL_FULL();
    const ideal = targetAccel / outputTransfer(omega, p);
    const maxForce = excursionLimit(omega, p) / coneTransfer(omega, p);
    return Math.min(ideal, maxForce);
};

export const deriveThreeWay = () => {
    const woofer = driverCoeffs(WOOFER);
    const mid = driverCoeffs(MID);
    const tweeter = driverCoeffs(TWEETER);
    const radiator = driverCoeffs(RADIATOR);

    // 氣彈簧（機械域，N/m）
    const Kad = RHO_C2 * woofer.Sd ** 2 / BOX.Vb;
    const Kar = RHO_C2 * radiator.Sd ** 2 / BOX.Vb;
    const Kab = RHO_C2 * woofer.Sd * radiator.Sd / BOX.Vb;

    const I = DRIVE_CURRENT;
    // 此刻 p 還沒成形，先給行列式需要的那幾項
    const partial = { woofer, radiator, Kad, Kar, Kab, current: I };
    // 次低頻段內的最大音盆位移（m）：固定滿幅驅動力掃 20~100 Hz 取峰。
    // 調諧點的音盆幾乎不動，拿調諧點當「滿幅」會得到一個趨近 0 的參考值。
    let peakCone = 0;
    for (let f = 20; f <= 100; f += 1) {
        const x = fullForce(partial) * coneTransfer(TAU * f, partial);
        if (x > peakCone) peakCone = x;
    }
    return {
        woofer, mid, tweeter, radiator,
        Kad, Kar, Kab, current: I,
        // 箱體調諧：振膜在箱內之共振（由 Kb 反得；校驗 ≈ 36 Hz）
        Fb: Math.sqrt((radiator.K + Kar) / radiator.M) / TAU,
        // 低音盆之箱內共振（氣彈簧抬高 fs）
        wooferInBox: Math.sqrt((woofer.K + Kad) / woofer.M) / TAU,
        // 滿幅位移參考（mm）。低音取次低頻段的峰值（見上），中高音取準靜態。
        // 三分頻的相對量級由此物理決定，不是人為增益。
        xRefMm: {
            woofer: peakCone * 1000,
            mid: mid.Bl * I / mid.K * 1000,
            tweeter: tweeter.Bl * I / tweeter.K * 1000
        },
        // 滿幅時之箱內氣壓（Pa）——供「帶寬隨氣壓」之響應參照。
        //
        // 氣壓由兩片振膜共同決定 p ∝ -(Sd·Xw + Sr·Xr)，只算低音盆會高估：
        // 調諧點附近被動振膜幾乎反相全額抵消，氣壓本來就該趨近 0。
        // 靜態耦合解 Xr = -Kab·Xw / (Kr + Kar)，代回即可。
        pRefPa: RHO_C2 * Math.abs(
            woofer.Sd - radiator.Sd * Kab / (radiator.K + Kar)
        ) * (woofer.Bl * I / (woofer.K + Kad)) / BOX.Vb
    };
};

export const createRadiatorState = () => ({ xw: 0, vw: 0, xr: 0, vr: 0 });

const deriv = (s, p, Fw) => {
    const aw = (Fw - p.woofer.R * s.vw - (p.woofer.K + p.Kad) * s.xw - p.Kab * s.xr) / p.woofer.M;
    const ar = (-p.radiator.R * s.vr - (p.radiator.K + p.Kar) * s.xr - p.Kab * s.xw) / p.radiator.M;
    return { dxw: s.vw, dvw: aw, dxr: s.vr, dvr: ar };
};

/** 低音雙自由度單步 RK4（h 秒；Fw 牛頓）。純函數，便於測試。 */
export const stepRadiator = (s, Fw, h, p) => {
    const k1 = deriv(s, p, Fw);
    const s2 = { xw: s.xw + k1.dxw * h / 2, vw: s.vw + k1.dvw * h / 2, xr: s.xr + k1.dxr * h / 2, vr: s.vr + k1.dvr * h / 2 };
    const k2 = deriv(s2, p, Fw);
    const s3 = { xw: s.xw + k2.dxw * h / 2, vw: s.vw + k2.dvw * h / 2, xr: s.xr + k2.dxr * h / 2, vr: s.vr + k2.dvr * h / 2 };
    const k3 = deriv(s3, p, Fw);
    const s4 = { xw: s.xw + k3.dxw * h, vw: s.vw + k3.dvw * h, xr: s.xr + k3.dxr * h, vr: s.vr + k3.dvr * h };
    const k4 = deriv(s4, p, Fw);
    return {
        xw: s.xw + h / 6 * (k1.dxw + 2 * k2.dxw + 2 * k3.dxw + k4.dxw),
        vw: s.vw + h / 6 * (k1.dvw + 2 * k2.dvw + 2 * k3.dvw + k4.dvw),
        xr: s.xr + h / 6 * (k1.dxr + 2 * k2.dxr + 2 * k3.dxr + k4.dxr),
        vr: s.vr + h / 6 * (k1.dvr + 2 * k2.dvr + 2 * k3.dvr + k4.dvr)
    };
};

/** 箱內氣壓（Pa，正為壓縮）∝ -(Sd·Xw + Sr·Xr)。調諧處兩者相消故最小。 */
export const boxPressure = (s, p) => -RHO_C2 * (p.woofer.Sd * s.xw + p.radiator.Sd * s.xr) / BOX.Vb;

/** 低音盆加速度（m/s²）——遠場輻射聲壓 ∝ 加速度。 */
export const coneAccel = (s, Fw, p) =>
    (Fw - p.woofer.R * s.vw - (p.woofer.K + p.Kad) * s.xw - p.Kab * s.xr) / p.woofer.M;

/** 中／高音之準靜態行程（m）：X = Bl·I·amp / K（amp 為該頻段包絡 0..1）。 */
export const staticExcursion = (driver, p, amp) => driver.Bl * p.current * amp / driver.K;
