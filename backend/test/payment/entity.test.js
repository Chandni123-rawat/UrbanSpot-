const assert = require("node:assert/strict");
const { test } = require("node:test");
const { matchesPayment } = require("../../src/Services/paymentEntity");

test("checks the full provider identity and financial terms for every payment status", () => {
    const expected = { paymentId: "pay_abc", orderId: "order_abc", amount: 1234 };
    const entity = { id: expected.paymentId, order_id: expected.orderId, amount: expected.amount, currency: "INR" };
    for (const status of ["authorized", "captured", "failed"]) {
        assert.equal(matchesPayment({ ...entity, status }, expected), true);
    }
    assert.equal(matchesPayment(null, expected), false);
    for (const mismatch of [{ id: "pay_other" }, { order_id: "order_other" }, { amount: "1234" },
        { amount: 1233 }, { currency: "USD" }]) {
        assert.equal(matchesPayment({ ...entity, status: "authorized", ...mismatch }, expected), false);
    }
});
