// Using node-global-key-listener for global keyboard monitoring
const { GlobalKeyboardListener } = require('node-global-key-listener');

/**
 * Keyboard Monitor for WPM Calculation
 * Tracks typing activity and calculates words per minute
 */
class KeyboardMonitor {
    constructor(eventEmitter) {
        this.eventEmitter = eventEmitter;
        this.keyboardListener = null;
        this.isMonitoring = false;
        
        this.keystrokes = [];
        this.maxKeystrokeAge = 60000; // Retain a minute for session analytics.
        this.wpmWindow = 5000;
        this.burstTimeout = 2500;
        this.wpmUpdateInterval = 80; // 12 FPS like Python app (was 1000ms)
        this.wpmTimer = null;
        
        // Typing session data
        this.currentSession = {
            startTime: null,
            totalKeystrokes: 0,
            currentWPM: 0,
            lastKeystrokeTime: 0
        };
        
        this.idleTimeout = 1000; // 1 second idle timeout like Python app
        
        // Fallback mode flag
        this.fallbackMode = false;

        
        console.log('Keyboard Monitor initialized');
    }

    /**
     * Start keyboard monitoring
     */
    async startMonitoring() {
        try {
            if (this.isMonitoring) {
                console.log('Keyboard monitoring already active');
                return { success: true };
            }

            console.log('Starting keyboard monitoring...');
            this.resetSession();
            this.fallbackMode = false;
            if (process.platform === 'darwin') {
                this.readCount = this.loadMacCounter();
                this.previousCount = this.readCount();
            } else {
                const listener = new GlobalKeyboardListener();
                this.keyboardListener = listener;
                listener.addListener(event => {
                    if (event.state === 'DOWN') this.handleKeyPress(event);
                }).catch(error => {
                    if (this.keyboardListener === listener) this.handlePermissionError(error);
                });
            }
            this.startWPMCalculation();

            this.isMonitoring = true;
            console.log('✅ Keyboard monitoring started successfully');
            console.log('🧪 Test: Type something to see if WPM detection works...');

            return { success: true };

        } catch (error) {
            console.error('❌ Failed to start keyboard monitoring:', error);
            this.eventEmitter.emit('keyboard-fallback', { message: 'WPM unavailable' });
            throw new Error(`Keyboard monitoring failed: ${error.message}`);
        }
    }

    /**
     * Stop keyboard monitoring
     */
    async stopMonitoring() {
        try {
            if (!this.isMonitoring) {
                console.log('Keyboard monitoring not active');
                return { success: true };
            }

            console.log('Stopping keyboard monitoring...');

            clearInterval(this.wpmTimer);
            this.wpmTimer = null;
            this.isMonitoring = false;
            const listener = this.keyboardListener;
            this.keyboardListener = null;
            this.readCount = null;
            listener?.kill();
            console.log('Keyboard monitoring stopped');

            return { success: true };

        } catch (error) {
            console.error('Failed to stop keyboard monitoring:', error);
            throw new Error(`Keyboard monitoring stop failed: ${error.message}`);
        }
    }

    loadMacCounter() {
        return require('./mac-key-count.node');
    }

    pollMacCounter() {
        const count = this.readCount();
        const delta = count - this.previousCount;
        this.previousCount = count;
        // Rebase after a session reset or a long suspension.
        if (delta > 0 && delta <= 100) this.recordKeystrokes(delta);
    }

    /**
     * Enhanced error handling and permission guidance
     */
    handlePermissionError(error) {
        console.error('🚫 Keyboard monitoring permission error:', error.message);
        console.error('');
        console.error('💡 Solutions for Windows:');
        console.error('   1. Close the app completely');
        console.error('   2. Right-click the app and select "Run as Administrator"');
        console.error('   3. If using antivirus, add the app to exclusions');
        console.error('   4. Check Windows Defender settings');
        console.error('');
        console.error('💡 Alternative: Use the "Test WPM" button for manual testing');
        
        this.enableFallbackMode();
    }

    /**
     * Trigger manual activity for testing
     */
    triggerActivity() {
        console.log('🎯 Manual activity triggered');
        this.manualActivityTrigger = true;
    }

    /**
     * Simulate typing activity when triggered manually
     */
    simulateTypingActivity() {
        this.recordKeystrokes(1);
        this.calculateAndEmitWPM();
    }

    handleKeyPress(event) {
        if (!this.getTypingKey(event)) return;
        this.recordKeystrokes(1);
        this.calculateAndEmitWPM();
    }

    recordKeystrokes(count) {
        const now = Date.now();
        for (let i = 0; i < count; i++) this.keystrokes.push({ timestamp: now });
        this.currentSession.totalKeystrokes += count;
        this.currentSession.lastKeystrokeTime = now;
        this.currentSession.startTime ??= now;
    }

    /**
     * Get the typing key name if it's a valid typing key, otherwise return null
     */
    getTypingKey(keyEvent) {
        // Handle case where keyEvent might be an object without a name property
        if (!keyEvent || typeof keyEvent !== 'object') {

            return false;
        }
        
        const nameObj = keyEvent.name;
        
        // Handle different name formats
        let key = null;
        
        if (typeof nameObj === 'string') {
            // Old format - simple string
            key = nameObj;
        } else if (typeof nameObj === 'object' && nameObj !== null) {
            // New format - object with key states
            // Find the key that is currently pressed (true value)
            const pressedKeys = Object.entries(nameObj)
                .filter(([keyName, isPressed]) => isPressed === true)
                .map(([keyName]) => keyName);
            
            if (pressedKeys.length === 1) {
                key = pressedKeys[0];
            } else if (pressedKeys.length > 1) {
                // Multiple keys pressed - could be valid (like Shift+A)
                // For typing detection, we'll focus on the non-modifier key
                const nonModifierKeys = pressedKeys.filter(k => !this.isModifierKey(k));
                if (nonModifierKeys.length === 1) {
                    key = nonModifierKeys[0];
                } else {
                    // Multiple non-modifier keys or complex combination - skip
                    return false;
                }
            } else {
                // No keys pressed (all false) - likely a release event
                return false;
            }
        } else {

            return false;
        }
        
        // If no valid key found
        if (!key || typeof key !== 'string') {
            return false;
        }
        
        const isTyping = this.isValidTypingKey(key);
        
        if (!isTyping) {
            return null;
        } else {
            return key;
        }
    }

    /**
     * Check if key is a typing key (not modifier, function, or mouse key)
     */
    isTypingKey(keyEvent) {
        return this.getTypingKey(keyEvent) !== null;
    }

    /**
     * Helper method to check if a key is a modifier key
     */
    isModifierKey(key) {
        const modifierKeys = [
            'LEFT CTRL', 'RIGHT CTRL', 'LEFT ALT', 'RIGHT ALT',
            'LEFT SHIFT', 'RIGHT SHIFT', 'LEFT META', 'RIGHT META',
            'CTRL', 'ALT', 'SHIFT', 'META', 'CMD', 'COMMAND'
        ];
        return modifierKeys.includes(key);
    }

    /**
     * Check if a key is a valid typing key
     */
    isValidTypingKey(key) {
        // Exclude modifier keys
        const modifierKeys = [
            'LEFT CTRL', 'RIGHT CTRL', 'LEFT ALT', 'RIGHT ALT',
            'LEFT SHIFT', 'RIGHT SHIFT', 'LEFT META', 'RIGHT META',
            'CAPS LOCK', 'BACKSPACE', 'TAB', 'ESC', 'INSERT', 'DELETE',
            'HOME', 'END', 'PAGE UP', 'PAGE DOWN',
            'CTRL', 'ALT', 'SHIFT', 'META', 'CMD', 'COMMAND'
        ];

        // Exclude function keys
        const functionKeys = [
            'F1', 'F2', 'F3', 'F4', 'F5', 'F6',
            'F7', 'F8', 'F9', 'F10', 'F11', 'F12'
        ];

        // Exclude arrow keys
        const arrowKeys = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
        
        // EXCLUDE MOUSE CLICKS - Enhanced detection
        const mouseKeys = [
            'MOUSE LEFT', 'MOUSE RIGHT', 'MOUSE MIDDLE',
            'MOUSE 4', 'MOUSE 5', 'MOUSE WHEEL UP', 'MOUSE WHEEL DOWN',
            'LEFT MOUSE', 'RIGHT MOUSE', 'MIDDLE MOUSE',
            'MOUSE_LEFT', 'MOUSE_RIGHT', 'MOUSE_MIDDLE',
            'LEFT BUTTON', 'RIGHT BUTTON', 'MIDDLE BUTTON',
            'BUTTON 1', 'BUTTON 2', 'BUTTON 3', 'BUTTON 4', 'BUTTON 5'
        ];

        // Check if key should be excluded
        const isModifier = modifierKeys.includes(key);
        const isFunction = functionKeys.includes(key);
        const isArrow = arrowKeys.includes(key);
        const isMouse = mouseKeys.includes(key) || 
                       (key.includes('MOUSE') || key.includes('BUTTON') || 
                        key.includes('CLICK') || key.includes('SCROLL'));

        // Additional safety check for numeric keys that might be mouse buttons
        if (/^[0-9]{2,}$/.test(key)) {
            return false;
        }

        return !isModifier && !isFunction && !isArrow && !isMouse;
    }

    /**
     * Start WPM calculation timer - FAST UPDATES LIKE PYTHON APP
     */
    startWPMCalculation() {
        if (this.wpmTimer) {
            clearInterval(this.wpmTimer);
        }
        
        this.wpmTimer = setInterval(() => {
            if (this.readCount) this.pollMacCounter();
            this.calculateAndEmitWPM();
        }, this.wpmUpdateInterval);
    }

    calculateAndEmitWPM() {
        try {
            const stats = this.getCurrentStats();
            this.currentSession.currentWPM = stats.wpm;
            this.eventEmitter.emit('typing-stats', stats);
        } catch (error) {
            console.error('❌ Error calculating WPM:', error);
        }
    }

    calculateWPM(currentTime = Date.now()) {
        const keys = this.keystrokes;
        if (keys.length < 2) return 0;

        const last = keys[keys.length - 1].timestamp;
        if (currentTime - last > this.idleTimeout) return 0;

        // Anchor the window to the newest sample so UI refreshes don't change the rate.
        // Include short thinking pauses, but start fresh after a longer break.
        let first = keys.length - 1;
        while (first > 0) {
            const prior = keys[first - 1].timestamp;
            if (last - prior > this.wpmWindow ||
                keys[first].timestamp - prior > this.burstTimeout) break;
            first--;
        }

        const start = keys[first].timestamp;
        const elapsed = last - start;
        if (elapsed < 400) return 0; // Avoid extrapolating from a quick tap.

        // The first sample starts the clock. On macOS it can be a whole
        // batch of keys, all pressed before the measured interval.
        while (keys[first].timestamp === start) first++;
        const wpm = (keys.length - first) * 60000 / (5 * elapsed);
        return Math.round(wpm * 10) / 10;
    }

    /**
     * Clean old keystrokes to maintain performance
     */
    cleanOldKeystrokes(currentTime = Date.now()) {
        const cutoffTime = currentTime - this.maxKeystrokeAge;
        this.keystrokes = this.keystrokes.filter(keystroke => 
            keystroke.timestamp > cutoffTime
        );
    }

    /**
     * Reset typing session
     */
    resetSession() {
        this.currentSession = {
            startTime: null,
            totalKeystrokes: 0,
            currentWPM: 0,
            lastKeystrokeTime: 0
        };
        this.keystrokes = [];
        console.log('Typing session reset');
    }

    /**
     * Get current typing statistics
     */
    getCurrentStats() {
        const now = Date.now();
        this.cleanOldKeystrokes(now);
        const wpm = this.calculateWPM(now);
        
        return {
            wpm: wpm,
            totalKeystrokes: this.currentSession.totalKeystrokes,
            sessionDuration: this.currentSession.startTime ? 
                Math.round((now - this.currentSession.startTime) / 1000) : 0,
            lastKeystroke: this.currentSession.lastKeystrokeTime,
            isActive: this.isRecentlyActive(now),
            keystrokesInLastMinute: this.keystrokes.length
        };
    }

    /**
     * Check if user has typed recently
     */
    isRecentlyActive(currentTime = Date.now(), threshold = this.idleTimeout) {
        return this.currentSession.totalKeystrokes > 0 &&
            currentTime - this.currentSession.lastKeystrokeTime <= threshold;
    }

    /**
     * Get detailed session analytics
     */
    getSessionAnalytics() {
        const now = Date.now();
        const stats = this.getCurrentStats();
        
        // Calculate typing rhythm (keystrokes per 10-second intervals)
        const rhythm = this.calculateTypingRhythm(now);
        
        // Calculate average WPM over session
        const sessionDuration = stats.sessionDuration;
        const averageWPM = sessionDuration > 0 ? 
            (stats.totalKeystrokes / sessionDuration) * 12 : 0; // 60 seconds / 5 chars per word

        return {
            ...stats,
            averageWPM: Math.round(averageWPM * 10) / 10,
            peakWPM: this.getPeakWPM(),
            typingRhythm: rhythm,
            accuracy: this.calculateTypingAccuracy()
        };
    }

    /**
     * Calculate typing rhythm (keystrokes in 10-second intervals)
     */
    calculateTypingRhythm(currentTime) {
        const intervals = [];
        const intervalDuration = 10000; // 10 seconds
        const maxIntervals = 6; // Last 60 seconds
        
        for (let i = 0; i < maxIntervals; i++) {
            const intervalEnd = currentTime - (i * intervalDuration);
            const intervalStart = intervalEnd - intervalDuration;
            
            const keystrokesInInterval = this.keystrokes.filter(keystroke =>
                keystroke.timestamp >= intervalStart && keystroke.timestamp < intervalEnd
            ).length;
            
            intervals.unshift(keystrokesInInterval);
        }
        
        return intervals;
    }

    /**
     * Get peak WPM in current session
     */
    getPeakWPM() {
        // This is a simplified implementation
        // In a more advanced version, you'd track WPM over time
        return this.currentSession.currentWPM;
    }

    /**
     * Calculate typing accuracy (simplified)
     */
    calculateTypingAccuracy() {
        // This is a placeholder - real accuracy would require
        // tracking actual text input vs intended text
        return 100; // Default to 100% for now
    }

    /**
     * Check if monitoring is active
     */
    isActive() {
        return this.isMonitoring;
    }

    /**
     * Enable fallback mode when global keyboard listener fails
     */
    enableFallbackMode() {
        console.log('🔄 Enabling fallback mode - manual WPM testing available');
        console.log('💡 Use the "Test WPM" button in the UI to simulate typing for testing');
        console.log('💡 Or type in the built-in typing test area for real WPM detection');
        
        // Set a flag to indicate fallback mode
        this.fallbackMode = true;
        
        // Emit a special event to notify the UI
        this.eventEmitter.emit('keyboard-fallback', {
            mode: 'fallback',
            message: 'Global keyboard monitoring failed. Admin rights required for global keystroke detection.',
            solutions: [
                'Close app and run as Administrator',
                'Check antivirus/Windows Defender settings',
                'Use Test WPM button for manual testing',
                'Use built-in typing area for real WPM detection'
            ]
        });
    }







    /**
     * Get monitoring status
     */
    getStatus() {
        return {
            isMonitoring: this.isMonitoring,
            hasListener: !!(this.readCount || this.keyboardListener),
            isGlobalListener: this.keyboardListener && this.keyboardListener.kill !== undefined,
            fallbackMode: this.fallbackMode,
            sessionActive: this.currentSession.startTime !== null,
            currentWPM: this.currentSession.currentWPM,
            totalKeystrokes: this.currentSession.totalKeystrokes
        };
    }
}

module.exports = KeyboardMonitor;