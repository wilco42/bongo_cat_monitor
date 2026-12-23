// Run with electron test/smoke.js [--shutdown]. Never capture real input.
const { app, powerMonitor } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
app.setPath('userData', fs.mkdtempSync(path.join(app.getPath('temp'), 'bongo-test-')));
app.setAppPath(path.resolve(__dirname, '..'));
const { GlobalKeyboardListener } = require('node-global-key-listener');
let listening = false;
const KeyboardMonitor = require('../src/keyboard-monitor');
const SerialManager = require('../src/serial');
const target = '/dev/tty.usbserial-1120';
const missing = process.argv.includes('--shutdown');
if (missing) {
    fs.writeFileSync(path.join(app.getPath('userData'), 'bongo-cat-settings.json'),
        JSON.stringify({ startMinimized: false }));
}
const attempts = [];
SerialManager.prototype.getAvailablePorts = async () =>
    [{ path: '/dev/tty.other' }, ...missing ? [] : [{ path: target }]];
SerialManager.prototype.connectToDevice = async function(port) {
    attempts.push(port);
    this.eventEmitter.emit('connection-change', { connected: true, port });
    return { success: true };
};
let monitor;
KeyboardMonitor.prototype.loadMacCounter = function() {
    monitor = this;
    let count = 800;
    return () => ++count;
};
GlobalKeyboardListener.prototype.addListener = async () => { listening = true; };
GlobalKeyboardListener.prototype.kill = () => { listening = false; };
setTimeout(() => app.exit(2), 8000);
app.once('browser-window-created', (_, window) => {
    let shown = false;
    window.on('show', () => { shown = true; });
    window.webContents.once('did-finish-load', async () => {
        try {
            const interval = await window.webContents.executeJavaScript('window.electronAPI.getSettings().then(s => s.updateInterval)');
            assert.equal(interval, 1000);
            await new Promise(resolve => setTimeout(resolve, 1800));
            if (process.platform === 'darwin') {
                assert.equal(typeof require('../src/mac-key-count.node'), 'function');
                const ram = await window.webContents.executeJavaScript('document.getElementById("ramValue").textContent');
                const memory = await require('../src/memory').readMemory();
                assert.ok(Math.abs(parseInt(ram) - memory.used / memory.total * 100) < 5, ram);
                console.log('Live RAM reading', ram);
                assert.deepEqual(attempts, missing ? [] : [target]);
                const wpm = await window.webContents.executeJavaScript('document.getElementById("wpmValue").textContent');
                assert.ok(parseInt(wpm) > 0, wpm);
                monitor.readCount = () => monitor.previousCount;
                await new Promise(resolve => setTimeout(resolve, 1200));
                assert.equal(await window.webContents.executeJavaScript('document.getElementById("wpmValue").textContent'), '0 WPM');
            } else assert.ok(listening);
            if (process.platform === 'darwin') {
                assert.equal(shown, missing, 'Default launch should stay hidden until activation');
                assert.equal(window.isVisible(), missing);
                app.emit('activate');
                assert.ok(window.isVisible());
                window.close();
                assert.equal(window.isVisible(), false);
            }
            console.log('Smoke test ready to quit');
            if (process.argv.includes('--shutdown')) powerMonitor.emit('shutdown');
            else app.quit();
            assert.equal(listening, false);
            if (monitor) assert.equal(monitor.wpmTimer, null);
        } catch (error) {
            console.error(error);
            app.exit(1);
        }
    });
});
require('../main');
