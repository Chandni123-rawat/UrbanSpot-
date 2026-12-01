const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readVerification, readAttempt } = require("../../src/Services/paymentRequest");

test("reads only the supported verification and attempt fields", () => {
    const signature = "a".repeat(64);
    assert.deepEqual(readVerification({
        razorpay_order_id: "order_fixture", razorpay_payment_id: "pay_fixture",
        razorpay_signature: signature, amount: 1,
    }), { orderId: "order_fixture", paymentId: "pay_fixture", signature });
    assert.equal(readAttempt({ paymentId: "pay_fixture" }), "pay_fixture");
});

test("rejects absent and malformed payment bodies", () => {
    for (const input of [undefined, null, [], "pay_fixture", {}, { paymentId: "order_fixture" }]) {
        assert.equal(readVerification(input), null);
        assert.equal(readAttempt(input), null);
    }
    assert.equal(readVerification({
        razorpay_order_id: "order_fixture", razorpay_payment_id: "pay_fixture", razorpay_signature: "z".repeat(64),
    }), null);
});
