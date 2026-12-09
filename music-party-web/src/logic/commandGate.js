/**
 * 指令節流閘。
 *
 * 舊的寫法是「距上次送出不足 500ms 就整下丟掉」，而且丟掉時不更新任何時間戳。
 * 於是只要點得比 500ms 密，每次判定都超時、每次都丟——只有停手半秒才過得去，
 * 看起來就是「一直點就永遠冷卻不好」。
 *
 * 這裡改成排隊式節流：第一次立刻送，期間的點擊進佇列，額度一到就依序補送。
 * 點五下就是五下，只是被攤平在時間軸上，不會漏。
 *
 * 每個 key 各自節流（暫停、下一首、播放模式互不擠壓）。
 * now / schedule 可注入，測試不必吃真實計時器。
 */
export function createCommandGate({ intervalMs, maxQueue = 5, now = Date.now, schedule, cancel } = {}) {
    if (typeof intervalMs !== 'number' || intervalMs < 0) throw new TypeError('intervalMs 需為非負數');
    const setter = schedule || ((fn, ms) => setTimeout(fn, ms));
    const clearer = cancel || ((handle) => clearTimeout(handle));
    const lanes = new Map();

    const laneOf = (key) => {
        let lane = lanes.get(key);
        if (!lane) {
            lane = { lastAt: -Infinity, queue: [], handle: null };
            lanes.set(key, lane);
        }
        return lane;
    };

    const pump = (key) => {
        const lane = laneOf(key);
        lane.handle = null;
        if (!lane.queue.length) return;

        const delay = lane.lastAt + intervalMs - now();
        if (delay > 0) {
            lane.handle = setter(() => pump(key), delay);
            return;
        }

        lane.lastAt = now();
        const run = lane.queue.shift();
        run();
        if (lane.queue.length) lane.handle = setter(() => pump(key), intervalMs);
    };

    /** 送一個指令；回傳是否立刻送出（false 表示已排隊）。 */
    const push = (key, run) => {
        const lane = laneOf(key);
        const immediate = !lane.handle && !lane.queue.length && now() - lane.lastAt >= intervalMs;

        if (immediate) {
            lane.lastAt = now();
            run();
            return true;
        }

        // 佇列滿了就把最舊的擠掉：留新點擊比較貼近意圖
        if (lane.queue.length >= maxQueue) lane.queue.shift();
        lane.queue.push(run);
        if (!lane.handle) pump(key);
        return false;
    };

    /** 目前還有沒有排在後面的指令（測試與 UI 用）。 */
    const pending = (key) => laneOf(key).queue.length;

    /** 清空單一 key 或全部（換房、斷線時用）。 */
    const reset = (key) => {
        const keys = key === undefined ? [...lanes.keys()] : [key];
        for (const k of keys) {
            const lane = lanes.get(k);
            if (!lane) continue;
            if (lane.handle) clearer(lane.handle);
            lane.handle = null;
            lane.queue.length = 0;
            lane.lastAt = -Infinity;
        }
    };

    return { push, pending, reset };
}
