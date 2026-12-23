#include <CoreGraphics/CoreGraphics.h>
#include <node_api.h>

// Only read the session-wide counter. No event tap or individual key data.
static napi_value read_count(napi_env env, napi_callback_info info) {
    uint32_t count = CGEventSourceCounterForEventType(
        kCGEventSourceStateCombinedSessionState, kCGEventKeyDown);
    napi_value result;
    napi_create_uint32(env, count, &result);
    return result;
}

NAPI_MODULE_INIT() {
    napi_value fn;
    napi_create_function(env, "readCount", NAPI_AUTO_LENGTH, read_count, NULL, &fn);
    return fn;
}
