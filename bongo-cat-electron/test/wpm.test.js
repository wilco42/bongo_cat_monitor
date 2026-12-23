const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const KeyboardMonitor = require('../src/keyboard-monitor');

function setup(t) {
    t.mock.timers.enable({ apis: ['Date'], now: 10000 });
    const monitor = new KeyboardMonitor(new EventEmitter());
    return { monitor, advance: ms => t.mock.timers.tick(ms) };
}

for (const speed of [20, 60, 120, 240]) {
    test(`steady typing at ${speed} WPM stays accurate between refreshes`, t => {
        const { monitor, advance } = setup(t);
        const interval = 12000 / speed;
        for (let ms = 0; ms <= 6000; ms += interval) {
            monitor.recordKeystrokes(1);
            if (ms >= 600) assert.equal(monitor.getCurrentStats().wpm, speed);
            advance(interval);
        }
        assert.equal(monitor.getCurrentStats().wpm, speed);
        assert.equal(monitor.getCurrentStats().wpm, speed);
    });
}

test('idle clears the display and a new burst ignores the old pace', t => {
    const { monitor, advance } = setup(t);
    for (let i = 0; i < 6; i++) {
        monitor.recordKeystrokes(1);
        advance(100);
    }
    advance(1000);
    monitor.eventEmitter.once('typing-stats', stats => {
        assert.equal(stats.wpm, 0);
        assert.equal(stats.isActive, false);
    });
    monitor.calculateAndEmitWPM();
    advance(1600);
    monitor.recordKeystrokes(1);
    assert.equal(monitor.getCurrentStats().wpm, 0);
    advance(400);
    monitor.recordKeystrokes(1);
    assert.equal(monitor.getCurrentStats().wpm, 30);
    assert.equal(monitor.getCurrentStats().keystrokesInLastMinute, 8);
});

test('Mac counter measures changes since the first sample, including batches', t => {
    const { monitor, advance } = setup(t);
    let count = monitor.previousCount = 500;
    monitor.readCount = () => count;
    for (let i = 0; i < 6; i++) {
        advance(160);
        count += 2;
        monitor.pollMacCounter();
    }
    assert.equal(monitor.getCurrentStats().wpm, 150);
    assert.equal(monitor.getCurrentStats().totalKeystrokes, 12);
});

test('event listener counts digits and spaces and ignores editing and mouse keys', t => {
    const { monitor } = setup(t);
    for (const name of ['0', '9', 'SPACE', 'A', 'BACKSPACE', 'MOUSE LEFT', 'LEFT']) {
        monitor.handleKeyPress({ name });
    }
    assert.equal(monitor.getCurrentStats().totalKeystrokes, 4);
});

test('a short pause affects the rate until it leaves the five-second window', t => {
    const { monitor, advance } = setup(t);
    monitor.recordKeystrokes(1);
    advance(1500);
    monitor.recordKeystrokes(1);
    assert.equal(monitor.getCurrentStats().wpm, 8);
    for (let i = 0; i < 25; i++) {
        advance(200);
        monitor.recordKeystrokes(1);
    }
    assert.equal(monitor.getCurrentStats().wpm, 60);
});
