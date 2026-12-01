const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { test } = require("node:test");
const { createPaymentController } = require("../../src/Controllers/paymentController");

const secret = "fixture-key";
const payment = { id: 3, status: "PENDING", amount: "12.34", currency: "INR", razorpay_order_id: "order_fixture" };
const entity = { id: "pay_fixture", order_id: "order_fixture", amount: 1234, currency: "INR", status: "captured" };
const signature = createHmac("sha256", secret).update("order_fixture|pay_fixture").digest("hex");

function fixture({ provider = entity, known = payment, locked = payment, attemptCount = 1, expired = false,
    reserveRefund, submitReservedRefund, logger, failWrite, bookingAmount = "12.34" } = {}) {
    const calls = [];
    const booking = { id: 7, status: "PENDING_PAYMENT", seeker_id: 4, owner_id: 5, expired, amount: bookingAmount };
    const controller = createPaymentController({
        db: { query: async (_sql, params) => {
            assert.deepEqual(params, ["7", 4, "order_fixture"]);
            return { rows: known ? [known] : [] };
        } },
        transaction: async callback => {
            const result = await callback({ query: async (sql) => {
            calls.push(sql);
            if (failWrite && sql.includes(failWrite)) throw new Error("fixture database write failed");
            if (sql.includes("FROM bookings")) return { rows: [booking] };
            if (sql.includes("SELECT * FROM payments")) return { rows: [locked] };
            if (sql.includes("INSERT INTO")) return { rowCount: attemptCount };
            if (sql.includes("UPDATE payments")) return { rows: [{ ...payment, status: "SUCCESS" }] };
            if (sql.includes("UPDATE bookings")) return { rows: [{ ...booking, status: "CONFIRMED" }] };
            throw new Error("Unexpected query");
            } });
            calls.push("commit");
            return result;
        },
        bookingHandler: handler => handler,
        bookingError: (status, message) => Object.assign(new Error(message), { status }),
        positiveId: id => id === "7",
        razorpay: { request: async path => { calls.push(path); return provider; } },
        keySecret: secret,
        notifyBooking: async (_client, _id, event) => calls.push(event),
        reserveRefund, submitReservedRefund, logger,
    });
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
    return { calls, res, verify: (signed = signature) => controller.verifyPayment({
        params: { id: "7" }, user: { userId: 4 }, body: {
            razorpay_order_id: "order_fixture", razorpay_payment_id: "pay_fixture", razorpay_signature: signed,
        },
    }, res) };
}

test("verifies captured payment and returns confirmed booking", async () => {
    const { verify, res, calls } = fixture();
    await verify();
    assert.equal(calls[0], "/payments/pay_fixture");
    assert.deepEqual(res.body, { booking: { id: 7, status: "CONFIRMED" }, payment: { status: "SUCCESS" } });
    assert.deepEqual(calls.slice(-3), ["confirmed", "payment-success", "commit"]);
});

test("rejects foreign orders and bad HMACs before contacting the provider", async () => {
    const foreign = fixture({ known: null });
    await assert.rejects(foreign.verify(), { status: 404 });
    assert.equal(foreign.calls.length, 0);
    const invalid = fixture();
    await assert.rejects(invalid.verify("a".repeat(64)), { status: 400 });
    assert.equal(invalid.calls.length, 0);
});

test("returns 202 only for matching authorized payments", async () => {
    const pending = fixture({ provider: { ...entity, status: "authorized" } });
    await pending.verify();
    assert.equal(pending.res.code, 202);
    assert.equal(pending.calls.length, 1);
    const invalid = fixture({ provider: { ...entity, status: "authorized", amount: 1 } });
    await assert.rejects(invalid.verify(), { status: 400 });
    assert.equal(invalid.calls.length, 1);
});

test("classifies a different provider payment ID as an upstream error before settlement", async () => {
    for (const provider of [null, { ...entity, id: "pay_other" }]) {
        const invalid = fixture({ provider });
        await assert.rejects(invalid.verify(), { status: 502, message: "Razorpay returned an unexpected payment." });
        assert.deepEqual(invalid.calls, ["/payments/pay_fixture"]);
    }
});

test("does not reapply confirmation or overwrite another payment's attempt", async () => {
    const replay = fixture({ locked: { ...payment, status: "SUCCESS", razorpay_payment_id: entity.id } });
    await replay.verify();
    assert.equal(replay.calls.some(call => call.includes("UPDATE payments")), false);
    const conflict = fixture({ attemptCount: 0 });
    await assert.rejects(conflict.verify(), { status: 409 });
    assert.equal(conflict.calls.some(call => call.includes("UPDATE payments")), false);
});

test("a repeat failure for the same attempt does not rewrite the payment or notify again", async () => {
    const repeated = fixture({
        provider: { ...entity, status: "failed" },
        locked: { ...payment, status: "FAILED", razorpay_payment_id: entity.id },
    });
    await repeated.verify();
    assert.deepEqual(repeated.res.body, {
        booking: { id: 7, status: "PENDING_PAYMENT" }, payment: { status: "FAILED" },
    });
    assert.equal(repeated.calls.length, 5);
    assert.equal(repeated.calls.some(call => call.includes("UPDATE payments")), false);
});

test("keeps the committed late-payment response when reserved refund submission fails", async () => {
    const warnings = [];
    const refunds = [];
    const late = fixture({
        expired: true,
        reserveRefund: async (_client, paid) => paid,
        submitReservedRefund: async refund => {
            assert.equal(late.calls.at(-1), "commit");
            refunds.push(refund.id);
            throw new Error("private provider response");
        },
        logger: { warn: message => warnings.push(message) },
    });
    await late.verify();
    assert.deepEqual(refunds, [3]);
    assert.deepEqual(late.res.body, { booking: { id: 7, status: "EXPIRED" }, payment: { status: "SUCCESS" } });
    assert.deepEqual(warnings, ["Reserved Razorpay refund submission failed after payment settlement."]);
});

test("customer handlers fail closed when authentication supplies no valid seeker", async () => {
    const controller = createPaymentController({
        bookingHandler: handler => handler,
        bookingError: (status, message) => Object.assign(new Error(message), { status }),
    });
    for (const handler of [controller.createPayment, controller.paymentHistory, controller.verifyPayment, controller.recordFailedAttempt]) {
        for (const user of [undefined, {}, { userId: "4" }, { userId: 0 }]) {
            await assert.rejects(handler({ user }, {}), { status: 401 });
        }
    }
});

test("a failed settlement write prevents confirmation side effects and a success response", async () => {
    const { verify, calls, res } = fixture({ failWrite: "UPDATE bookings" });
    await assert.rejects(verify(), /fixture database write failed/);
    assert.equal(calls.includes("commit"), false);
    assert.equal(calls.includes("payment-success"), false);
    assert.equal(res.body, undefined);
});

test("an eligible capture must also match the locked booking total", async () => {
    for (const bookingAmount of ["12.35", null]) {
        const { verify, calls, res } = fixture({ bookingAmount });
        await assert.rejects(verify(), { status: 409, message: "The captured payment does not match the current booking total." });
        assert.equal(calls.some(call => call.includes("INSERT INTO") || call.includes("UPDATE bookings")), false);
        assert.equal(res.body, undefined);
    }
});

test("a late failed attempt leaves a captured payment and confirmed booking intact", async () => {
    const captured = { ...payment, status: "SUCCESS", razorpay_payment_id: "pay_other" };
    const { verify, calls, res } = fixture({
        provider: { ...entity, status: "failed" }, locked: captured,
    });
    await verify();
    assert.equal(res.body.payment.status, "SUCCESS");
    assert.equal(calls.some(call => call.includes("UPDATE payments") || call.includes("UPDATE bookings")), false);
    assert.equal(calls.some(call => call.startsWith("payment-failed:")), false);
});
