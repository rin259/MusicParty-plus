/**
 * 指令冷卻閘：冷卻期內的點擊直接拋棄。
 *
 * 兩條規矩都要守住：
 * <ol>
 *   <li>冷卻期內按下的，不排隊、不補送——按五下只會有一兩下生效，這是有意的；</li>
 *   <li>被拋棄的那一下<b>不</b>刷新基準，只有真的送出才落時間。否則連點會把基準
 *       一路往前推，永遠等不到冷卻結束。</li>
 * </ol>
 *
 * 每個動作一條通道（暫停、下一首、播放模式互不影響）。
 * now 可注入，測試不必等真實時間。
 */
export function createCommandGate({ intervalMs, now = Date.now } = {}) {
    if (typeof intervalMs !== 'number' || intervalMs < 0) throw new TypeError('intervalMs 需為非負數');
    const lanes = new Map();

    /**
     * 試著通過。
     * @returns {boolean} true 表示這次可以送出（且已刷新基準），false 表示被冷卻擋下
     */
    const tryPass = (key) => {
        const lastAt = lanes.get(key);
        const at = now();
        if (lastAt !== undefined && at - lastAt < intervalMs) return false;
        lanes.set(key, at);
        return true;
    };

    /** 還剩多少毫秒才冷卻好；0 表示現在就能按。 */
    const remaining = (key) => {
        const lastAt = lanes.get(key);
        if (lastAt === undefined) return 0;
        return Math.max(0, intervalMs - (now() - lastAt));
    };

    /** 清掉冷卻（換房、斷線時用）；不給 key 就全部清。 */
    const reset = (key) => {
        if (key === undefined) lanes.clear();
        else lanes.delete(key);
    };

    return { tryPass, remaining, reset };
}
