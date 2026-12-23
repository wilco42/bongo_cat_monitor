// Electron does not await async event handlers. Keep ordinary quits pending
// only until cleanup settles or the serial driver exceeds the deadline.
module.exports = function installShutdown(app, powerMonitor, cleanup) {
    let quitting = false;
    let systemShutdown = false;
    let exited = false;

    function finish() {
        if (exited) return;
        exited = true;
        app.exit(0);
    }

    function start() {
        if (quitting) return;
        quitting = true;
        const deadline = setTimeout(() => {
            console.warn('Cleanup timed out, exiting');
            finish();
        }, 1500);

        Promise.allSettled(cleanup().map(async stop => stop())).then(results => {
            clearTimeout(deadline);
            for (const result of results) {
                if (result.status === 'rejected') console.error('Cleanup failed:', result.reason);
            }
            finish();
        });
    }

    app.on('before-quit', event => {
        if (!systemShutdown) event.preventDefault();
        start();
    });
    // Never veto a system shutdown or wait for a second quit request.
    powerMonitor.on('shutdown', () => {
        systemShutdown = true;
        start();
    });
    return () => quitting;
};
