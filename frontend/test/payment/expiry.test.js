import assert from "node:assert/strict";
import { test } from "node:test";
import { watchPaymentExpiry } from "../../src/Services/paymentExpiry.js";

test("expires a checkout hold at its deadline and cancels the watcher on teardown", () => {
    const start = Date.parse("2026-12-02T00:00:00Z");
    const expiry = "2026-12-02T00:00:01Z";
    let now = start;
    let scheduled, expired = 0;
    const clock = {
        setTimeout(callback, delay) { scheduled = { callback, delay }; return 1; },
        clearTimeout(id) { if (id === 1) scheduled = undefined; },
    };
    const stop = watchPaymentExpiry(expiry, () => expired++, clock, () => now);
    assert.equal(scheduled.delay, 1000);
    assert.equal(expired, 0);
    stop();
    assert.equal(scheduled, undefined);
    watchPaymentExpiry(expiry, () => expired++, clock, () => now);
    now += 1000;
    scheduled.callback();
    assert.equal(expired, 1);
    watchPaymentExpiry(expiry, () => expired++, clock, () => now);
    watchPaymentExpiry(null, () => expired++, clock, () => now);
    assert.equal(expired, 2);
});
