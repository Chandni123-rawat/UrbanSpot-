const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createPaymentRoutes } = require("../../src/Routes/paymentRoutes");

test("registers authentication before the booking-scoped create handler", () => {
    const registrations = [];
    const router = { post: (...args) => registrations.push(args) };
    const authenticate = () => {};
    const createPayment = () => {};
    assert.equal(createPaymentRoutes({ Router: () => router, authenticate, controller: { createPayment } }), router);
    assert.deepEqual(registrations, [["/:id/create", authenticate, createPayment]]);
});
