const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { test } = require("node:test");
const { verifiesCheckout, verifiesWebhook } = require("../../src/Services/paymentSignature");

const fixtureSecret = "mock-signature-key";
const sign = payload => createHmac("sha256", fixtureSecret).update(payload).digest("hex");

test("checkout signature binds the stored order and payment IDs", () => {
    const signature = sign("order_fixture|pay_fixture");
    assert.equal(verifiesCheckout(fixtureSecret, "order_fixture", "pay_fixture", signature), true);
    assert.equal(verifiesCheckout(fixtureSecret, "order_other", "pay_fixture", signature), false);
    assert.equal(verifiesCheckout(fixtureSecret, "order_fixture", "pay_other", signature), false);
});

test("webhook verification requires the exact raw bytes", () => {
    const rawBody = Buffer.from('{ "event": "payment.captured" }');
    const signature = sign(rawBody);
    assert.equal(verifiesWebhook(fixtureSecret, rawBody, signature), true);
    assert.equal(verifiesWebhook(fixtureSecret, Buffer.from('{"event":"payment.captured"}'), signature), false);
    assert.equal(verifiesWebhook(fixtureSecret, rawBody.toString(), signature), false);
});

test("malformed signatures are rejected without decoding a partial digest", () => {
    const rawBody = Buffer.from("{}");
    for (const signature of [undefined, [], "a".repeat(63), "a".repeat(65), "a".repeat(63) + "g",
        "a".repeat(63) + "\n"]) {
        assert.equal(verifiesWebhook(fixtureSecret, rawBody, signature), false);
    }
});
