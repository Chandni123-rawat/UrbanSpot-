const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { test } = require("node:test");
const { createPaymentController } = require("../../src/Controllers/paymentController");

const secret = "hook-fixture";
const payload = { event: "payment.captured", payload: { payment: { entity: {
    id: "pay_fixture", order_id: "order_fixture", amount: 1234, currency: "INR", status: "captured",
} } } };

function fixture({ known = true, duplicate = false } = {}) {
    const calls = [];
    const { razorpayWebhook } = createPaymentController({
        bookingHandler: handler => handler,
        bookingError: (status, message) => Object.assign(new Error(message), { status }),
        webhookSecret: secret,
        transaction: callback => callback({ query: async (sql) => {
            calls.push(sql);
            if (sql.startsWith("SELECT booking_id")) return { rows: known ? [{ booking_id: 7 }] : [] };
            if (sql.includes("INSERT INTO razorpay_webhook_events")) return { rowCount: duplicate ? 0 : 1 };
            if (sql.includes("FROM bookings")) return { rows: [{ id: 7, status: "CONFIRMED" }] };
            if (sql.includes("SELECT * FROM payments")) return { rows: [{
                id: 3, status: "SUCCESS", amount: "12.34", currency: "INR", razorpay_payment_id: "pay_fixture",
            }] };
            if (sql.includes("INSERT INTO razorpay_payment_attempts")) return { rowCount: 1 };
            throw new Error("Unexpected query");
        } }),
    });
    return { calls, run: (body = payload, tamper = false) => {
        const rawBody = Buffer.from(JSON.stringify(body));
        const signature = createHmac("sha256", secret).update(rawBody).digest("hex");
        return razorpayWebhook({
            rawBody: tamper ? Buffer.concat([rawBody, Buffer.from(" ")]) : rawBody,
            body: {},
            get: name => name === "x-razorpay-signature" ? signature : "event_fixture",
        }, { json: response => response });
    } };
}

test("verifies exact webhook bytes before opening a transaction", async () => {
    const { run, calls } = fixture();
    await assert.rejects(run(payload, true), { status: 400 });
    assert.equal(calls.length, 0);
});

test("dispatches supported events from the signed body and skips duplicate delivery", async () => {
    const fresh = fixture();
    assert.deepEqual(await fresh.run(), { received: true });
    assert.equal(fresh.calls.length, 5);
    const duplicate = fixture({ duplicate: true });
    assert.deepEqual(await duplicate.run(), { received: true });
    assert.equal(duplicate.calls.length, 2);
});

test("leaves unmatched events unclaimed and ignores unsupported events", async () => {
    const { run, calls } = fixture({ known: false });
    await run();
    assert.equal(calls.length, 1);
    await run({ event: "order.paid" });
    assert.equal(calls.length, 1);
});
