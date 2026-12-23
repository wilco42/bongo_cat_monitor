const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const installShutdown = require('../src/shutdown');
const SystemMonitor = require('../src/system-monitor');

function setup(...steps) {
    const app = new EventEmitter();
    const power = new EventEmitter();
    app.exit = code => app.emit('exit', code);
    const exited = once(app, 'exit');
    const quitting = installShutdown(app, power, () => steps);
    return { app, power, exited, quitting };
}

test('repeated quit waits for a single disconnect even if another step fails', async () => {
    let calls = 0;
    const pending = Promise.withResolvers();
    const { app, exited, quitting } = setup(
        () => { throw new Error('mock monitor error'); },
        () => { calls++; return pending.promise; }
    );
    let prevented = 0;
    const event = { preventDefault() { prevented++; } };
    app.emit('before-quit', event);
    app.emit('before-quit', event);
    assert.ok(quitting());
    assert.equal(prevented, 2);
    assert.equal(calls, 1);
    pending.resolve();
    assert.deepEqual(await exited, [0]);
});

test('shutdown never vetoes macOS termination', async () => {
    let calls = 0;
    const { app, power, exited } = setup(() => calls++);
    power.emit('shutdown', { preventDefault: assert.fail });
    app.emit('before-quit', { preventDefault: assert.fail });
    assert.deepEqual(await exited, [0]);
    assert.equal(calls, 1);
});

test('a stalled serial close has a deadline', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { app, exited } = setup(() => new Promise(() => {}));
    app.emit('before-quit', { preventDefault() {} });
    t.mock.timers.tick(1500);
    assert.deepEqual(await exited, [0]);
});

test('stopping during the initial stats read cannot restart polling', async () => {
    const monitor = new SystemMonitor(new EventEmitter());
    const pending = Promise.withResolvers();
    monitor.updateSystemStats = () => pending.promise;
    const started = monitor.startMonitoring();
    monitor.stopMonitoring();
    pending.resolve();
    await started;
    assert.equal(monitor.isActive(), false);
    assert.equal(monitor.monitoringInterval, null);
});

test('disconnect cancels retries and waits for the port close callback', async t => {
    const SerialManager = require('../src/serial');
    const serial = new SerialManager(new EventEmitter());
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let attempts = 0;
    serial.connectToDevice = async () => { attempts++; };
    serial.currentPortPath = 'mock-port';
    await serial.handleConnectionError(new Error('mock unplug'));
    await serial.handleConnectionError(new Error('mock duplicate'));
    let close;
    serial.port = { isOpen: true, close(callback) { close = callback; } };
    const disconnect = serial.disconnect();
    await serial.handleConnectionError(new Error('mock close error'));
    assert.ok(serial.port);
    close();
    await disconnect;
    t.mock.timers.tick(3000);
    assert.equal(serial.port, null);
    assert.equal(serial.reconnectTimer, null);
    assert.equal(attempts, 0);
});
