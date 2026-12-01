const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createPaymentProvider } = require("../../src/Services/paymentProvider");

const keys = { keyId: "rzp_test_fixture", keySecret: "fixture-secret" };

test("sends a test-mode order request and returns the provider response", async () => {
    const provider = createPaymentProvider({
        ...keys,
        fetchImpl: async (url, options) => {
            assert.equal(url, "https://api.razorpay.com/v1/orders");
            assert.equal(options.method, "POST");
            assert.equal(options.redirect, "error");
            assert.equal(options.headers.authorization, "Basic " + Buffer.from("rzp_test_fixture:fixture-secret").toString("base64"));
            assert.deepEqual(JSON.parse(options.body), { amount: 100, currency: "INR" });
            return { ok: true, json: async () => ({ id: "order_fixture" }) };
        },
    });
    assert.equal(provider.keyId, keys.keyId);
    assert.deepEqual(await provider.request("/orders", { method: "POST", body: { amount: 100, currency: "INR" } }),
        { id: "order_fixture" });
});

test("rejects live or incomplete credentials", () => {
    assert.throws(() => createPaymentProvider({ ...keys, keyId: "rzp_live_fixture" }), /test credentials/);
    assert.throws(() => createPaymentProvider({ ...keys, keySecret: " " }), /test credentials/);
});

test("normalizes provider HTTP and response parsing failures", async () => {
    for (const response of [{ ok: false }, { ok: true, json: async () => { throw new Error(keys.keySecret); } }]) {
        const provider = createPaymentProvider({ ...keys, fetchImpl: async () => response });
        await assert.rejects(provider.request("/orders"), { status: 502, message: "Razorpay request failed." });
    }
});

test("bounds a stalled response body", async () => {
    const provider = createPaymentProvider({
        ...keys,
        timeoutMs: 5,
        fetchImpl: async (_url, { signal }) => ({
            ok: true,
            json: () => require("node:timers/promises").setTimeout(1000, undefined, { signal }),
        }),
    });
    await assert.rejects(provider.request("/orders"), { status: 504, message: "Razorpay did not respond in time." });
});

test("bounds the wait for provider headers and does not retry an uncertain order create", async () => {
    let calls = 0;
    const provider = createPaymentProvider({
        ...keys,
        timeoutMs: 5,
        fetchImpl: async (_url, { signal }) => {
            calls++;
            await require("node:timers/promises").setTimeout(1000, undefined, { signal });
            assert.fail("The provider deadline should abort the wait for headers");
        },
    });
    await assert.rejects(provider.request("/orders", { method: "POST", body: { amount: 100, currency: "INR" } }),
        { status: 504, message: "Razorpay did not respond in time." });
    assert.equal(calls, 1);
});

test("discards upstream error bodies and rejects non-object success payloads", async () => {
    let cancelled = false;
    const provider = createPaymentProvider({ ...keys, fetchImpl: async () => ({
        ok: false, body: { cancel: async () => { cancelled = true; } },
    }) });
    await assert.rejects(provider.request("/orders"), { status: 502 });
    assert.equal(cancelled, true);
    for (const payload of [null, [], "ok"]) {
        const malformed = createPaymentProvider({ ...keys, fetchImpl: async () => ({ ok: true, json: async () => payload }) });
        await assert.rejects(malformed.request("/orders"), { status: 502, message: "Razorpay request failed." });
    }
});
