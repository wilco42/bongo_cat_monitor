const { test } = require('node:test');
const assert = require('node:assert/strict');
const { macMemory } = require('../src/memory');
const SerialManager = require('../src/serial');

const sample = size => `Mach Virtual Memory Statistics: (page size of ${size} bytes)
Pages free:                     10.
Pages active:                  500.
Pages wired down:              150.
Pages purgeable:                50.
File-backed pages:             340.
Anonymous pages:               400.
Pages stored in compressor:    290.
Pages occupied by compressor:  100.
`;

for (const size of [4096, 16384]) {
    test(`macOS RAM excludes cache and counts compressed bytes at ${size} bytes/page`, () => {
        assert.deepEqual(macMemory(sample(size), 1000 * size), {
            total: 1000 * size, used: 600 * size, available: 400 * size,
            free: 10 * size, active: 500 * size
        });
    });
}

test('missing counters cannot turn into a false zero reading', () => {
    assert.throws(() => macMemory(sample(4096).replace('Anonymous pages', 'Unknown'), 4096000));
});

test('ESP32 receives the same rounded RAM percentage as the window', async () => {
    const serial = new SerialManager();
    let command;
    serial.sendCommand = async value => { command = value; };
    serial.sendAnimationCommands = async () => {};
    const { used, total } = macMemory(sample(16384), 1000 * 16384);
    await serial.sendCombinedStats({ cpu: 12, memory: used / total * 100 }, { wpm: 48 });
    assert.equal(command, 'STATS:CPU:12,RAM:60,WPM:48');
});
