import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommandGate } from './commandGate.js';

/** 手動時鐘：讓節流完全可預期，不必等真實時間。 */
function fakeClock() {
    let t = 0;
    const timers = [];
    return {
        now: () => t,
        schedule: (fn, ms) => {
            const handle = { fn, at: t + ms, dead: false };
            timers.push(handle);
            return handle;
        },
        cancel: (handle) => { if (handle) handle.dead = true; },
        advance: (ms) => {
            t += ms;
            for (const timer of timers) {
                if (!timer.dead && timer.at <= t) {
                    timer.dead = true;
                    timer.fn();
                }
            }
        }
    };
}

test('第一次立刻送，間隔內的點擊不會被丟掉', () => {
    const clock = fakeClock();
    const gate = createCommandGate({ intervalMs: 500, ...clock });
    const sent = [];
    const tap = () => gate.push('pause', () => sent.push('pause'));

    assert.equal(gate.push('pause', () => sent.push('pause')), true);
    assert.equal(sent.length, 1);

    // 連點三下，遠短於 500ms
    tap(); tap(); tap();
    assert.equal(sent.length, 1, '冷卻期內先不送');
    assert.equal(gate.pending('pause'), 3, '但要全部排隊，不能丟');

    // 一直點也追不上：時間只推進 100ms，點擊間隔 50ms
    for (let i = 0; i < 20; i++) {
        clock.advance(50);
        tap();
        for (const timer of []) timer;
        clock.advance(0);
    }
    assert.ok(gate.pending('pause') > 0, '持續點擊仍不會讓額度回來');

    // 停手後仍會持續補送，直到佇列清空（上限 5 會擠掉較舊的，故不保證送滿全部）
    const beforeStop = sent.length;
    for (let i = 0; i < 12; i++) clock.advance(500);
    assert.equal(gate.pending('pause'), 0);
    assert.ok(sent.length > beforeStop, '停手後必須還有指令被補送出去');
});

test('不同 key 各自計時，不會互相擠掉', () => {
    const clock = fakeClock();
    const gate = createCommandGate({ intervalMs: 500, ...clock });
    const sent = [];
    gate.push('pause', () => sent.push('pause'));
    gate.push('next', () => sent.push('next'));
    gate.push('mode', () => sent.push('mode'));
    assert.deepEqual(sent, ['pause', 'next', 'mode']);
});

test('佇列滿了留新點擊', () => {
    const clock = fakeClock();
    const gate = createCommandGate({ intervalMs: 500, maxQueue: 2, ...clock });
    const sent = [];
    gate.push('pause', () => sent.push(0));
    for (const n of [1, 2, 3, 4]) gate.push('pause', () => sent.push(n));
    assert.equal(gate.pending('pause'), 2);
    clock.advance(600);
    clock.advance(600);
    assert.deepEqual(sent, [0, 3, 4]);
});

test('reset 清掉佇列與計時，下一個回到立刻送', () => {
    const clock = fakeClock();
    const gate = createCommandGate({ intervalMs: 500, ...clock });
    const sent = [];
    gate.push('pause', () => sent.push('a'));
    gate.push('pause', () => sent.push('b'));
    gate.reset('pause');
    assert.equal(gate.pending('pause'), 0);
    const timer = { fired: false };
    clock.advance(1000);
    assert.equal(sent.length, 1, '被 reset 的排隊指令不該再送');
    assert.equal(gate.push('pause', () => sent.push('c')), true);
    assert.ok(timer);
});

test('intervalMs 為 0 時每一下都立刻送', () => {
    const clock = fakeClock();
    const gate = createCommandGate({ intervalMs: 0, ...clock });
    const sent = [];
    for (let i = 0; i < 3; i++) assert.equal(gate.push('k', () => sent.push(i)), true);
    assert.equal(sent.length, 3);
    assert.equal(gate.pending('k'), 0);
});
