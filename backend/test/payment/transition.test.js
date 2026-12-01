const assert = require("node:assert/strict");
const { test } = require("node:test");
const { paymentTransition } = require("../../src/Services/paymentTransition");

const capture = { id: "pay_fixture", status: "captured" };
const failed = { id: "pay_other", status: "failed" };
const pending = { status: "PENDING_PAYMENT", expired: false };

test("distinguishes eligible captures, late captures and unsupported booking states", () => {
    const payment = { status: "PENDING" };
    assert.equal(paymentTransition(pending, payment, capture), "confirm");
    assert.equal(paymentTransition({ ...pending, expired: true }, payment, capture), "refund");
    for (const status of ["EXPIRED", "CANCELLED", "PAYMENT_FAILED"]) {
        assert.equal(paymentTransition({ status }, payment, capture), "refund");
    }
    assert.equal(paymentTransition({ status: "ACTIVE" }, payment, capture), "conflict");
    assert.equal(paymentTransition(pending, payment, failed), "fail");
});

test("preserves terminal payments and rejects a competing capture", () => {
    for (const status of ["SUCCESS", "REFUNDED"]) {
        const payment = { status, razorpay_payment_id: capture.id };
        assert.equal(paymentTransition(pending, payment, capture), "unchanged");
        assert.equal(paymentTransition(pending, payment, failed), "unchanged");
        assert.equal(paymentTransition(pending, payment, { ...capture, id: "pay_other" }), "conflict");
    }
    assert.equal(paymentTransition(pending, { status: "PENDING" }, { status: "authorized" }), "conflict");
});

test("does not apply a provider event to an unrecognized local payment state", () => {
    for (const status of [undefined, null, "REFUND_PENDING", "UNKNOWN"]) {
        assert.equal(paymentTransition(pending, { status }, capture), "conflict");
        assert.equal(paymentTransition(pending, { status }, failed), "conflict");
    }
});
