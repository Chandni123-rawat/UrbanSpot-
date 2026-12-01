const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createPaymentRoutes } = require("../../src/Services/paymentRouterFactory");

test("registers authentication before the booking-scoped handlers", () => {
    const registrations = [];
    const router = { get: (...args) => registrations.push(args), post: (...args) => registrations.push(args) };
    const authenticate = () => {};
    const createPayment = () => {};
    const paymentHistory = () => {};
    const verifyPayment = () => {};
    const recordFailedAttempt = () => {};
    const razorpayWebhook = () => {};
    const controller = { createPayment, paymentHistory, verifyPayment, recordFailedAttempt, razorpayWebhook };
    assert.equal(createPaymentRoutes({ Router: () => router, authenticate, controller }), router);
    assert.deepEqual(registrations, [
        ["/webhook", razorpayWebhook],
        ["/:id/history", authenticate, paymentHistory], ["/:id/create", authenticate, createPayment],
        ["/:id/verify", authenticate, verifyPayment],
        ["/:id/attempt", authenticate, recordFailedAttempt],
    ]);
});
