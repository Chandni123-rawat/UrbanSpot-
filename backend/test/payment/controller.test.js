const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createPaymentController } = require("../../src/Controllers/paymentController");

function fixture({ booking = { id: 7, status: "PENDING_PAYMENT", amount: "12.34" }, previous, holdExpired = false,
    order = { id: "order_fixture", amount: 1234, currency: "INR" } } = {}) {
    const calls = [];
    const payment = { id: 3, status: "PENDING", amount: "12.34", razorpay_order_id: "order_fixture" };
    const rows = [booking, previous, payment, { expired: holdExpired }];
    const controller = createPaymentController({
        transaction: callback => callback({ query: async (sql, params) => {
            calls.push({ sql, params });
            return { rows: [rows.shift()] };
        } }),
        bookingHandler: handler => handler,
        bookingError: (status, message) => Object.assign(new Error(message), { status }),
        positiveId: id => id === "7",
        razorpay: { keyId: "rzp_test_fixture", request: async (path, options) => {
            calls.push({ path, options });
            return order;
        } },
    });
    const res = {
        status(code) { this.code = code; return this; },
        json(body) { this.body = body; return this; },
    };
    return { calls, res, create: (id = "7") => controller.createPayment({
        params: { id }, user: { userId: 4 }, body: { amount: 1 },
    }, res) };
}

test("creates checkout from the stored booking amount with the supplied response contract", async () => {
    const { create, calls, res } = fixture();
    await create();
    assert.deepEqual(calls[0].params, ["7", 4]);
    assert.equal(calls[2].options.body.amount, 1234);
    assert.equal(res.code, 201);
    assert.deepEqual(res.body, {
        payment: { id: 3, status: "PENDING", amount: "12.34" },
        razorpay: { keyId: "rzp_test_fixture", orderId: "order_fixture", amount: 1234, currency: "INR" },
    });
});

test("returns the existing matching order without another provider call", async () => {
    const { create, calls, res } = fixture({ previous: {
        id: 3, status: "PENDING", currency: "INR", amount: "12.34", razorpay_order_id: "order_existing",
    } });
    await create();
    assert.equal(calls.length, 2);
    assert.equal(res.code, 200);
    assert.equal(res.body.razorpay.orderId, "order_existing");
});

test("does not expose checkout for orders that are already settled", async () => {
    for (const status of ["SUCCESS", "REFUNDED"]) {
        const { create, calls, res } = fixture({ previous: {
            id: 3, status, currency: "INR", amount: "12.34", razorpay_order_id: "order_existing",
        } });
        await assert.rejects(create(), { status: 409 });
        assert.equal(calls.length, 2);
        assert.equal(res.body, undefined);
    }
});

test("rejects invalid IDs, inaccessible bookings and invalid amounts before calling Razorpay", async () => {
    for (const [setup, id, status, callsExpected] of [
        [{}, "0", 400, 0],
        [{ booking: null }, "7", 404, 1],
        [{ booking: { id: 7, status: "PENDING_PAYMENT", expired: true } }, "7", 409, 1],
        [{ booking: { id: 7, status: "PENDING_PAYMENT", amount: "0.99" } }, "7", 409, 1],
    ]) {
        const { create, calls } = fixture(setup);
        await assert.rejects(create(id), { status });
        assert.equal(calls.length, callsExpected);
    }
});

test("rejects malformed upstream orders before inserting payment records", async () => {
    const { create, calls } = fixture({ order: null });
    await assert.rejects(create(), { status: 502 });
    assert.equal(calls.length, 3);
});

test("retains the order association when the hold expires during provider order creation", async () => {
    const { create, calls, res } = fixture({ holdExpired: true });
    await assert.rejects(create(), { status: 409 });
    assert.match(calls[3].sql, /INSERT INTO payments/);
    assert.match(calls[4].sql, /clock_timestamp/);
    assert.equal(res.body, undefined);
});

test("scopes history to the booking seeker and distinguishes empty history from inaccessible bookings", async () => {
    const payment = { id: 3, amount: "12.34", created_at: new Date("2026-01-01T00:00:00Z"), attempts: [] };
    for (const row of [{ id: null }, payment, undefined]) {
        const history = createPaymentController({
            db: { query: async (sql, params) => {
                assert.match(sql, /b\.seeker_id = \$2/);
                assert.deepEqual(params, ["7", 4]);
                return { rows: row ? [row] : [] };
            } },
            bookingHandler: handler => handler,
            bookingError: (status, message) => Object.assign(new Error(message), { status }),
            positiveId: id => id === "7",
        }).paymentHistory;
        const req = { params: { id: "7" }, user: { userId: 4 } };
        const res = {
            set(name, value) { assert.deepEqual([name, value], ["Cache-Control", "no-store"]); return this; },
            json(body) { assert.deepEqual(body, { payments: row.id === null ? [] : [payment] }); },
        };
        if (row) await history(req, res);
        else await assert.rejects(history(req, res), { status: 404 });
    }
});
