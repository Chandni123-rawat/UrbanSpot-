const assert = require("node:assert/strict");
const { test } = require("node:test");
const { isProviderId } = require("../../src/Services/paymentIdentifiers");

test("accepts identifiers only for the expected provider entity", () => {
    assert.equal(isProviderId("order_Ab12", "order"), true);
    assert.equal(isProviderId("pay_Ab12", "payment"), true);
    assert.equal(isProviderId("rfnd_Ab12", "refund"), true);
    assert.equal(isProviderId("pay_Ab12", "order"), false);
    assert.equal(isProviderId("pay_Ab12", "__proto__"), false);
});

test("rejects empty suffixes, path characters and oversized identifiers", () => {
    for (const value of [null, {}, "order_", "order_a/b", "order_a%2Fb", "order_a\n", "order_" + "a".repeat(75)]) {
        assert.equal(isProviderId(value, "order"), false);
    }
    assert.equal(isProviderId("order_" + "a".repeat(74), "order"), true);
});
