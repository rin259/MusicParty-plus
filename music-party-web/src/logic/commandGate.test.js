import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommandGate } from './commandGate.js';

const clock = () => { let t = 0; return { now: () => t, tick: (ms) => { t += ms; } }; };

test('第一次立刻通过，冷却期内的点击被抛弃', () => {
    const c = clock();
    const gate = createCommandGate({ intervalMs: 1000, now: c.now });
    assert.equal(gate.tryPass('pause'), true);
    c.tick(30);
    for (let i = 0; i < 5; i++) {
        assert.equal(gate.tryPass('pause'), false, '冷却期内一律挡下');
        c.tick(30);
    }
});

test('被抛弃的点击不重置冷却——连点也不会把基准往前推', () => {
    const c = clock();
    const gate = createCommandGate({ intervalMs: 1000, now: c.now });
    gate.tryPass('pause'); // 基准落在 t=0

    // 一直点，每 30ms 一下，持续 1.2 秒。若被抛弃的点击会刷新基准，
    // 那 1000ms 后仍然通不过去。
    let passed = 0;
    for (let i = 0; i < 40; i++) {
        c.tick(30);
        if (gate.tryPass('pause')) passed++;
    }
    // 1.2 秒内、基准固定时，只有 t≈1000ms 那次能过。
    assert.equal(passed, 1, `被抛弃的点击不该延长冷却，实际通过 ${passed} 次`);
});

test('冷却过后再按立刻通过', () => {
    const c = clock();
    const gate = createCommandGate({ intervalMs: 1000, now: c.now });
    gate.tryPass('pause');
    c.tick(999);
    assert.equal(gate.tryPass('pause'), false);
    c.tick(1);
    assert.equal(gate.tryPass('pause'), true);
});

test('不排队：挡下的就是挡下，不会延后送出', () => {
    const c = clock();
    const gate = createCommandGate({ intervalMs: 1000, now: c.now });
    const sent = [];
    const press = () => { if (gate.tryPass('next')) sent.push(c.now()); };

    press();                      // t=0 通过
    for (let i = 0; i < 10; i++) { c.tick(50); press(); } // t=500 前全被抛弃
    assert.deepEqual(sent, [0], '被抛弃的不该留下任何待送记录');

    c.tick(600);                  // t=1100
    press();
    assert.deepEqual(sent, [0, 1100]);
});

test('不同动作各一条通道，互不挤占', () => {
    const c = clock();
    const gate = createCommandGate({ intervalMs: 1000, now: c.now });
    assert.equal(gate.tryPass('pause'), true);
    assert.equal(gate.tryPass('next'), true);
    assert.equal(gate.tryPass('mode'), true);
    assert.equal(gate.tryPass('pause'), false);
});

test('remaining 给得出还要等多久', () => {
    const c = clock();
    const gate = createCommandGate({ intervalMs: 1000, now: c.now });
    assert.equal(gate.remaining('pause'), 0);
    gate.tryPass('pause');
    c.tick(400);
    assert.equal(gate.remaining('pause'), 600);
    c.tick(600);
    assert.equal(gate.remaining('pause'), 0);
});

test('reset 让下一个立刻通过', () => {
    const c = clock();
    const gate = createCommandGate({ intervalMs: 1000, now: c.now });
    gate.tryPass('pause');
    gate.reset('pause');
    assert.equal(gate.tryPass('pause'), true);
});

test('intervalMs 0 时每一下都通过', () => {
    const c = clock();
    const gate = createCommandGate({ intervalMs: 0, now: c.now });
    for (let i = 0; i < 3; i++) assert.equal(gate.tryPass('k'), true);
});
