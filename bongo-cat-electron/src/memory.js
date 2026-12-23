const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const os = require('node:os');
const si = require('systeminformation');
const run = promisify(execFile);

function macMemory(output, total) {
    const pageSize = Number(output.match(/page size of (\d+) bytes/)?.[1]);
    const pages = new Map();
    for (const [, name, value] of output.matchAll(/^([^:\n]+):\s*(\d+)\./gm)) {
        pages.set(name, Number(value));
    }

    // Approximate Activity Monitor's Memory Used. File-backed pages are
    // reclaimable. Count the compressor's physical footprint only once.
    const app = Math.max(0, pages.get('Anonymous pages') - pages.get('Pages purgeable'));
    const used = (app + pages.get('Pages wired down') + pages.get('Pages occupied by compressor')) * pageSize;
    const free = pages.get('Pages free') * pageSize;
    if (!(pageSize > 0 && total > 0 && used >= 0 && used <= total && free >= 0 && free <= total)) {
        throw new Error('Invalid vm_stat memory counters');
    }
    return { total, used, free, available: total - used, active: pages.get('Pages active') * pageSize };
}

async function readMemory() {
    if (process.platform !== 'darwin') return si.mem();
    const { stdout } = await run('/usr/bin/vm_stat', { timeout: 1500 });
    return macMemory(stdout, os.totalmem());
}

module.exports = { macMemory, readMemory };
