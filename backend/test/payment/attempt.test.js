const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createPaymentController } = require("../../src/Controllers/paymentController");

function fixture(overrides) {
    const payment = { id: 3, amount: "12.34", currency: "INR", status: "PENDING", razorpay_order_id: "order_fixture" };
    const booking = { id: 7, seeker_id: 4, status: "PENDING_PAYMENT" };
    const queries = [];
    const { recordFailedAttempt } = createPaymentController({
        db: { query: async (_sql, params) => {
            assert.deepEqual(params, ["7", 4]);
            return { rows: [payment] };
        } },
        transaction: callback => callback({ query: async (sql, params) => {
            queries.push({ sql, params });
            if (sql.includes("FROM bookings")) return { rows: [booking] };
            if (sql.includes("SELECT * FROM payments")) return { rows: [payment] };
            if (sql.includes("INSERT INTO")) return { rowCount: 1 };
            if (sql.includes("UPDATE payments")) return { rows: [{ ...payment, status: "FAILED" }] };
            throw new Error("Unexpected query");
        } }),
        bookingHandler: handler => handler,
        bookingError: (status, message) => Object.assign(new Error(message), { status }),
        positiveId: id => id === "7",
        notifyBooking: async () => {},
        razorpay: { request: async () => ({
            id: "pay_fixture", order_id: "order_fixture", amount: 1234, currency: "INR", status: "failed", ...overrides,
        }) },
    });
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
    return { queries, res, run: () => recordFailedAttempt({
        params: { id: "7" }, user: { userId: 4 }, body: { paymentId: "pay_fixture" },
    }, res) };
}

test("records a provider-confirmed failed attempt against the locked order", async () => {
    const { run, res, queries } = fixture();
    await run();
    assert.deepEqual(res.body, { message: "Failed payment recorded." });
    assert.deepEqual(queries[2].params, ["pay_fixture", 3, "FAILED"]);
});

test("returns pending only for an attempt whose provider details match", async () => {
    const pending = fixture({ status: "authorized" });
    await pending.run();
    assert.equal(pending.res.code, 202);
    assert.equal(pending.queries.length, 0);
    const invalid = fixture({ status: "authorized", currency: "USD" });
    await assert.rejects(invalid.run(), { status: 400 });
    assert.equal(invalid.queries.length, 0);
});
