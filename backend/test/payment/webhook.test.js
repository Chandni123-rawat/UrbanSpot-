const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { test } = require("node:test");
const { createPaymentController } = require("../../src/Controllers/paymentController");

const secret = "hook-fixture";
const payload = { event: "payment.captured", payload: { payment: { entity: {
    id: "pay_fixture", order_id: "order_fixture", amount: 1234, currency: "INR", status: "captured",
} } } };

function fixture({ known = true, duplicate = false, applyRefund, bookingExists = true } = {}) {
    const calls = [];
    const { razorpayWebhook } = createPaymentController({
        bookingHandler: handler => handler,
        bookingError: (status, message) => Object.assign(new Error(message), { status }),
        webhookSecret: secret,
        applyRefund,
        transaction: callback => callback({ query: async (sql) => {
            calls.push(sql);
            if (sql.startsWith("SELECT booking_id")) return { rows: known ? [{ booking_id: 7 }] : [] };
            if (sql.startsWith("SELECT id, booking_id")) return { rows: [{ id: 3, booking_id: 7 }] };
            if (sql.includes("INSERT INTO razorpay_webhook_events")) return { rowCount: duplicate ? 0 : 1 };
            if (sql.includes("FROM bookings")) return { rows: bookingExists ? [{ id: 7, status: "CONFIRMED" }] : [] };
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

test("passes a matched refund to the refund service and rejects amounts above capture", async () => {
    const seen = [];
    const { run } = fixture({ applyRefund: async (_client, payment, refund) => seen.push([payment.id, refund.status]) });
    const refund = amount => ({ event: "refund.processed", payload: { refund: { entity: {
        id: "rfnd_fixture", payment_id: "pay_fixture", amount,
    } } } });
    assert.deepEqual(await run(refund(1234)), { received: true });
    await assert.rejects(run(refund(1235)), { status: 409 });
    assert.deepEqual(seen, [[3, "processed"]]);
});

test("rejects a malformed signed event before querying for related payments", async () => {
    const { run, calls } = fixture();
    for (const malformed of [null, [], {}, { event: "" }, { event: "payment.captured" }, {
        event: "refund.processed", payload: { refund: { entity: {
            id: "rfnd_fixture", payment_id: "pay_fixture", amount: 100, currency: "USD",
        } } },
    }]) await assert.rejects(run(malformed), { status: 400 });
    assert.deepEqual(calls, []);
});

test("cannot dispatch a refund when its booking is no longer available to lock", async () => {
    const { run, calls } = fixture({ bookingExists: false, applyRefund: async () => assert.fail("Unexpected refund dispatch") });
    await assert.rejects(run({ event: "refund.processed", payload: { refund: { entity: {
        id: "rfnd_fixture", payment_id: "pay_fixture", amount: 1234,
    } } } }), { status: 409 });
    assert.equal(calls.some(sql => sql.includes("SELECT * FROM payments")), false);
});

test("a webhook can be redelivered after a settlement error and is deduplicated after commit", async () => {
    let committed = false;
    let refundCalls = 0;
    const { razorpayWebhook } = createPaymentController({
        bookingHandler: handler => handler,
        bookingError: (status, message) => Object.assign(new Error(message), { status }),
        webhookSecret: secret,
        applyRefund: async () => {
            if (++refundCalls === 1) throw new Error("fixture refund write failed");
        },
        transaction: async callback => {
            let claimed = false;
            await callback({ query: async sql => {
                if (sql.startsWith("SELECT id, booking_id")) return { rows: [{ id: 3, booking_id: 7 }] };
                if (sql.includes("INSERT INTO razorpay_webhook_events")) {
                    claimed = !committed;
                    return { rowCount: claimed ? 1 : 0 };
                }
                if (sql.includes("FROM bookings")) return { rows: [{ id: 7 }] };
                if (sql.includes("FROM payments")) return { rows: [{
                    id: 3, status: "SUCCESS", amount: "12.34", currency: "INR", razorpay_payment_id: "pay_fixture",
                }] };
                throw new Error("Unexpected query");
            } });
            if (claimed) committed = true;
        },
    });
    const rawBody = Buffer.from(JSON.stringify({ event: "refund.processed", payload: { refund: { entity: {
        id: "rfnd_fixture", payment_id: "pay_fixture", amount: 1234,
    } } } }));
    const signature = createHmac("sha256", secret).update(rawBody).digest("hex");
    const req = { rawBody, get: name => name === "x-razorpay-signature" ? signature : "event_fixture" };
    const run = () => razorpayWebhook(req, { json: response => response });
    await assert.rejects(run(), /fixture refund write failed/);
    assert.equal(committed, false);
    assert.deepEqual(await run(), { received: true });
    assert.deepEqual(await run(), { received: true });
    assert.equal(committed, true);
    assert.equal(refundCalls, 2);
});
