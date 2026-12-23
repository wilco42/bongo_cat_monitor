const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

if (process.platform === 'darwin') {
    const headers = path.resolve(path.dirname(process.execPath), '../include/node');
    execFileSync('clang', [
        '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=13.0',
        '-bundle', '-undefined', 'dynamic_lookup', '-framework', 'CoreGraphics',
        '-I', headers, 'mac-key-count.c', '-o', 'src/mac-key-count.node'
    ], { cwd: __dirname, stdio: 'inherit' });
} else if (process.platform !== 'win32') {
    const bin = path.join(path.dirname(require.resolve('node-global-key-listener')), '../bin');
    fs.chmodSync(path.join(bin, 'X11KeyServer'), 0o755);
}
