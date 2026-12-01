const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { once } = require("node:events");
const { Module } = require("node:module");
const { test } = require("node:test");
const express = require("express");

test("mounts the original router export and uses the shared payment configuration", async () => {
    const secret = "fixture-webhook-secret";
    const oldSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = secret;
    let credentialsReads = 0;
    const fixtures = {
        "../middleware/authMiddleware": (req, res, next) => {
            if (!req.get("Authorization")) return res.sendStatus(401);
            req.user = { userId: 4 };
            return next();
        },
        "../config/db": {},
        "../config/razorpay": {
            testCredentials() { credentialsReads++; return { key_id: "rzp_test_fixture", key_secret: "fixture-key" }; },
        },
        "../services/bookingTransaction": {
            bookingHandler: handler => handler,
            bookingError: (status, message) => Object.assign(new Error(message), { status }),
            transaction: callback => callback({ query: async sql => ({ rows: [sql.includes("FROM bookings")
                ? { id: 7, amount: "12.34", status: "PENDING_PAYMENT" }
                : { id: 3, amount: "12.34", status: "PENDING", currency: "INR", razorpay_order_id: "order_fixture" }] }) }),
        },
        "../services/parkingValidation": { positiveId: id => id === "7" },
        "../services/refundService": {},
        "../services/notificationService": {},
    };
    const originalRequire = Module.prototype.require;
    let router;
    try {
        Module.prototype.require = function (id) {
            return Object.hasOwn(fixtures, id) ? fixtures[id] : originalRequire.call(this, id);
        };
        router = require("../../src/Routes/paymentRoutes");
        const controller = require("../../src/Controllers/paymentController");
        for (const name of ["createPayment", "verifyPayment", "razorpayWebhook", "paymentHistory", "recordFailedAttempt"]) {
            assert.equal(typeof controller[name], "function");
        }
    } finally {
        Module.prototype.require = originalRequire;
    }
    const app = express();
    app.use(express.json({ verify: (req, _res, buffer) => { req.rawBody = buffer; } }));
    app.use("/api/payments", router);
    const server = app.listen(0, "127.0.0.1");
    try {
        await once(server, "listening");
        const base = `http://127.0.0.1:${server.address().port}/api/payments`;
        assert.equal((await fetch(`${base}/7/create`, { method: "POST" })).status, 401);
        const order = await fetch(`${base}/7/create`, { method: "POST", headers: { Authorization: "Bearer fixture" } });
        assert.equal(order.status, 200);
        assert.deepEqual((await order.json()).razorpay, {
            keyId: "rzp_test_fixture", orderId: "order_fixture", amount: 1234, currency: "INR",
        });
        const body = '{"event":"order.paid"}';
        const webhook = await fetch(`${base}/webhook`, { method: "POST", body, headers: {
            "Content-Type": "application/json", "X-Razorpay-Event-Id": "evt_fixture",
            "X-Razorpay-Signature": createHmac("sha256", secret).update(body).digest("hex"),
        } });
        assert.deepEqual(await webhook.json(), { received: true });
        assert.equal(credentialsReads, 2);
    } finally {
        if (oldSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
        else process.env.RAZORPAY_WEBHOOK_SECRET = oldSecret;
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
});
