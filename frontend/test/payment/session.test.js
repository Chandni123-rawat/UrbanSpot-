import assert from "node:assert/strict";
import { test } from "node:test";
import { createPaymentSession } from "../../src/Services/paymentSession.js";

const signed = { razorpay_order_id: "order_fixture", razorpay_payment_id: "pay_fixture", razorpay_signature: "a".repeat(64) };

function fixture(verify = async () => ({ status: 202 }), loadSdk = async Checkout => Checkout, closeSdk = () => {}) {
    const states = [], requests = [];
    const instances = [];
    class Checkout {
        constructor(options) { this.options = options; instances.push(this); }
        on(event, callback) { assert.equal(event, "payment.failed"); this.fail = callback; }
        open() {}
        close() { this.options.modal.ondismiss(); closeSdk(); }
    }
    const api = { async post(path, body, options) {
        requests.push({ path, body, options });
        if (path.endsWith("/create")) return { data: { razorpay: {
            keyId: "rzp_test_fixture", orderId: "order_fixture", amount: 1234, currency: "INR",
        } } };
        if (path.endsWith("/verify")) return verify();
    } };
    const session = createPaymentSession({ api, id: "7", onState: state => states.push(state), loadCheckout: () => loadSdk(Checkout) });
    return { session, states, requests, instances };
}

test("guards duplicate checkout and allows reopening after dismissal", async () => {
    const { session, states, requests, instances } = fixture();
    await Promise.all([session.open(), session.open()]);
    assert.equal(requests.length, 1);
    instances[0].options.modal.ondismiss();
    assert.equal(states.at(-1).phase, "cancelled");
    await session.open();
    await instances[0].options.handler({});
    assert.equal(requests.length, 2);
    assert.equal(states.at(-1).phase, "checkout");
});

test("dismissal cannot release verification or pending capture", async () => {
    const { session, states, requests, instances } = fixture();
    await session.open();
    const verification = instances[0].options.handler(signed);
    instances[0].options.modal.ondismiss();
    await verification;
    await session.open();
    assert.equal(states.at(-1).phase, "pending");
    assert.equal(requests.length, 2);
});

test("records failed attempts and ignores callbacks after disposal", async () => {
    const { session, states, requests, instances } = fixture();
    await session.open();
    const checkout = instances[0];
    checkout.fail({ error: { metadata: { payment_id: "pay_fixture" } } });
    assert.deepEqual(requests[1].body, { paymentId: "pay_fixture" });
    session.close();
    await checkout.options.handler({});
    assert.equal(requests.length, 2);
    assert.equal(requests[1].options.signal.aborted, true);
    assert.equal(states.at(-1).phase, "checkout");
});

test("keeps an interrupted verification pending and reports a confirmed payment", async () => {
    for (const [verify, phase] of [
        [async () => { throw new Error("offline"); }, "pending"],
        [async () => ({ status: 200, data: { booking: { id: 7, status: "CONFIRMED" }, payment: { status: "SUCCESS" } } }), "success"],
    ]) {
        const { session, states, instances } = fixture(verify);
        await session.open();
        await instances[0].options.handler(signed);
        assert.equal(states.at(-1).phase, phase);
    }
});

test("never requests an order when SDK loading fails or the checkout has been disposed", async () => {
    const failed = fixture(undefined, async () => { throw new Error("SDK blocked"); });
    await failed.session.open();
    assert.equal(failed.states.at(-1).phase, "error");
    assert.equal(failed.requests.length, 0);

    let finish;
    const stale = fixture(undefined, Checkout => new Promise(resolve => { finish = () => resolve(Checkout); }));
    const opening = stale.session.open();
    stale.session.close();
    finish();
    await opening;
    assert.equal(stale.requests.length, 0);
    assert.equal(stale.instances.length, 0);
});

test("rechecks the same signed payment after a network failure without opening new checkout", async () => {
    let calls = 0;
    const { session, states, instances, requests } = fixture(async () => {
        if (++calls === 1) throw new Error("offline");
        return { status: 200, data: { booking: { id: 7, status: "CONFIRMED" }, payment: { status: "SUCCESS" } } };
    });
    await session.open();
    await instances[0].options.handler({ ...signed, ignored: true });
    assert.equal(states.at(-1).canRetryVerification, true);
    await session.open();
    await Promise.all([session.retryVerification(), session.retryVerification()]);
    assert.equal(states.at(-1).phase, "success");
    assert.equal(instances.length, 1);
    assert.deepEqual(requests.slice(1).map(request => request.body), [signed, signed]);
    session.close();
    await session.retryVerification();
    assert.equal(requests.length, 3);
});

test("aborts the session and releases checkout even when SDK teardown throws", async () => {
    let closes = 0;
    const { session, requests, instances } = fixture(undefined, undefined, () => {
        closes++;
        throw new Error("SDK teardown failed");
    });
    await session.open();
    session.close();
    session.close();
    await instances[0].options.handler({});
    assert.equal(closes, 1);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].options.signal.aborted, true);
});

test("keeps checkout locked when a verification response belongs to another booking or omits its payment status", async () => {
    for (const data of [
        { booking: { id: 8, status: "CONFIRMED" }, payment: { status: "SUCCESS" } },
        { booking: { id: 8, status: "PENDING_PAYMENT" }, payment: { status: "FAILED" } },
        { booking: { id: 7, status: "CONFIRMED" } },
    ]) {
        const { session, states, instances } = fixture(async () => ({ status: 200, data }));
        await session.open();
        await instances[0].options.handler(signed);
        await session.open();
        assert.equal(states.at(-1).phase, "pending");
        assert.equal(instances.length, 1);
    }
});

test("holds checkout pending without submitting or retrying malformed SDK callbacks", async () => {
    for (const malformed of [undefined, { ...signed, razorpay_order_id: "order_other" }, {
        ...signed, razorpay_signature: "x".repeat(64),
    }]) {
        const { session, requests, instances, states } = fixture();
        await session.open();
        await instances[0].options.handler(malformed);
        await session.retryVerification();
        await session.open();
        assert.equal(requests.length, 1);
        assert.equal(states.at(-1).phase, "pending");
        assert.equal(states.at(-1).canRetryVerification, false);
    }
});

test("releases the old checkout before a confirmed failure permits another attempt", async () => {
    let closed = 0;
    const { session, requests, instances, states } = fixture(async () => ({
        status: 200, data: { booking: { id: 7, status: "PENDING_PAYMENT" }, payment: { status: "FAILED" } },
    }), undefined, () => { closed++; });
    await session.open();
    await instances[0].options.handler(signed);
    assert.equal(closed, 1);
    assert.equal(states.at(-1).phase, "error");
    await session.open();
    await instances[0].options.handler(signed);
    assert.equal(instances.length, 2);
    assert.equal(requests.length, 3);
});
