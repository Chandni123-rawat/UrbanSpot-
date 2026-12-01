const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createHmac } = require("node:crypto");
const { test } = require("node:test");
const express = require("express");
const { createPaymentController } = require("../../src/Controllers/paymentController");
const { createPaymentRoutes } = require("../../src/Services/paymentRouterFactory");

test("serves authenticated payment routes and verifies raw webhook bodies over HTTP", async () => {
    const app = express();
    const secret = "http-webhook-fixture";
    const dbCalls = [];
    let webhookTransactions = 0;
    let providerCalls = 0;
    const controller = createPaymentController({
        db: { query: async (sql, values) => {
            dbCalls.push(values);
            return { rows: sql.includes("LEFT JOIN payments") ? [{ id: null }] : [] };
        } },
        razorpay: { request: async () => { providerCalls++; } },
        transaction: async callback => {
            webhookTransactions++;
            return callback({ query: async () => ({ rows: [] }) });
        },
        bookingHandler: handler => handler,
        bookingError: (status, message) => Object.assign(new Error(message), { status }),
        positiveId: id => /^\d+$/.test(id),
        webhookSecret: secret,
    });
    const authenticate = (req, res, next) => {
        if (req.get("Authorization") !== "Bearer fixture") return res.sendStatus(401);
        req.user = { userId: 4 };
        return next();
    };
    app.use(express.json({ verify: (req, _res, buffer) => { req.rawBody = buffer; } }));
    app.use("/api/payments", createPaymentRoutes({ Router: express.Router, authenticate, controller }));
    app.use((error, _req, res, _next) => res.status(error.status || 500).json({ message: error.message }));
    const server = app.listen(0, "127.0.0.1");
    try {
        await once(server, "listening");
        const base = `http://127.0.0.1:${server.address().port}/api/payments`;
        for (const [method, path] of [
            ["GET", "7/history"], ["POST", "7/create"], ["POST", "7/verify"], ["POST", "7/attempt"],
        ]) {
            assert.equal((await fetch(`${base}/${path}`, { method })).status, 401);
        }
        assert.deepEqual(dbCalls, []);
        const headers = { Authorization: "Bearer fixture" };
        const history = await fetch(`${base}/7/history`, { headers });
        assert.equal(history.status, 200);
        assert.equal(history.headers.get("cache-control"), "no-store");
        assert.deepEqual(await history.json(), { payments: [] });
        assert.deepEqual(dbCalls, [["7", 4]]);

        for (const path of ["verify", "attempt"]) {
            const missing = await fetch(`${base}/7/${path}`, { method: "POST", headers });
            assert.equal(missing.status, 400);
            assert.equal(typeof (await missing.json()).message, "string");
        }
        const paidOrder = {
            razorpay_order_id: "order_fixture", razorpay_payment_id: "pay_fixture", razorpay_signature: "a".repeat(64),
        };
        for (const [path, body] of [["verify", paidOrder], ["attempt", { paymentId: "pay_fixture" }]]) {
            const foreign = await fetch(`${base}/8/${path}`, {
                method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body),
            });
            assert.equal(foreign.status, 404);
        }
        assert.deepEqual(dbCalls, [["7", 4], ["8", 4, "order_fixture"], ["8", 4]]);
        assert.equal(providerCalls, 0);
        const body = '{ "event": "payment.captured", "payload": { "payment": { "entity": ' +
            '{ "id": "pay_fixture", "order_id": "order_fixture", "amount": 100, "currency": "INR", "status": "captured" } } } }';
        const signed = {
            "Content-Type": "application/json",
            "X-Razorpay-Event-Id": "event_fixture",
            "X-Razorpay-Signature": createHmac("sha256", secret).update(body).digest("hex"),
        };
        const accepted = await fetch(`${base}/webhook`, { method: "POST", headers: signed, body });
        assert.equal(accepted.status, 200);
        assert.deepEqual(await accepted.json(), { received: true });
        assert.equal(webhookTransactions, 1);
        const rejected = await fetch(`${base}/webhook`, { method: "POST", headers: signed, body: body + " " });
        assert.equal(rejected.status, 400);
        assert.equal(webhookTransactions, 1);
    } finally {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
});
