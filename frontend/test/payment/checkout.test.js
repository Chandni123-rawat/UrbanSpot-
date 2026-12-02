import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPaymentCheckout } from "../../src/Services/paymentCheckout.js";

function fixture() {
    const scripts = [];
    const browser = {
        setTimeout,
        clearTimeout,
        document: {
            createElement: () => ({ remove() { this.removed = true; } }),
            head: { append: script => scripts.push(script) },
        },
    };
    return { browser, scripts };
}

test("shares an in-flight checkout script and reuses its SDK", async () => {
    const { browser, scripts } = fixture();
    const load = loadPaymentCheckout({ browser });
    assert.equal(loadPaymentCheckout({ browser }), load);
    assert.equal(scripts.length, 1);
    assert.equal(scripts[0].src, "https://checkout.razorpay.com/v1/checkout.js");
    browser.Razorpay = class Checkout {};
    scripts[0].onload();
    assert.equal(await load, browser.Razorpay);
    assert.equal(await loadPaymentCheckout({ browser }), browser.Razorpay);
    assert.equal(scripts.length, 1);
});

test("removes failed or timed-out scripts and permits a retry", async () => {
    const { browser, scripts } = fixture();
    const missingSdk = loadPaymentCheckout({ browser });
    scripts[0].onload();
    await assert.rejects(missingSdk, /could not load/);
    assert.equal(scripts[0].removed, true);
    await assert.rejects(loadPaymentCheckout({ browser, timeoutMs: 5 }), /could not load/);
    assert.equal(scripts[1].removed, true);
    const retry = loadPaymentCheckout({ browser });
    browser.Razorpay = class Checkout {};
    scripts[2].onload();
    assert.equal(await retry, browser.Razorpay);
});
