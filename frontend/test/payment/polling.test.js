import assert from "node:assert/strict";
import { test } from "node:test";
import { pollPaymentBooking } from "../../src/Services/paymentPolling.js";

function fixture(get) {
    const bookings = [], errors = [], timers = new Map();
    let nextTimer = 0;
    const { stop, refresh } = pollPaymentBooking({
        api: { get }, id: "7", onBooking: booking => bookings.push(booking),
        onError: (message, unavailable = false) => errors.push({ message, unavailable }),
        clock: {
            setTimeout(callback) { const id = ++nextTimer; timers.set(id, callback); return id; },
            clearTimeout(id) { timers.delete(id); },
        },
    });
    return { bookings, errors, timers, stop, refresh, tick: async () => {
        const [id, callback] = timers.entries().next().value;
        timers.delete(id);
        await callback();
    } };
}

test("does not schedule another poll until the current request completes", async () => {
    let resolve;
    const state = fixture(() => new Promise(done => { resolve = done; }));
    assert.equal(state.timers.size, 0);
    resolve({ data: { booking: { id: 7, status: "PENDING_PAYMENT" } } });
    await Promise.resolve();
    assert.equal(state.timers.size, 1);
    state.stop();
    assert.equal(state.timers.size, 0);
});

test("can refresh confirmed checkout immediately without overlapping a booking poll", async () => {
    let calls = 0;
    const state = fixture(async () => ({ data: { booking: {
        id: 7, status: ++calls === 1 ? "PENDING_PAYMENT" : "CONFIRMED",
    } } }));
    await Promise.resolve();
    assert.equal(state.timers.size, 1);
    await Promise.all([state.refresh(), state.refresh()]);
    assert.equal(calls, 2);
    assert.equal(state.bookings.at(-1).status, "CONFIRMED");
    assert.equal(state.timers.size, 0);
    await state.refresh();
    assert.equal(calls, 2);
});

test("recovers from a transient failure and stops after a terminal booking state", async () => {
    let calls = 0;
    const state = fixture(async () => {
        if (++calls === 1) throw new Error("offline");
        return { data: { booking: { id: 7, status: "CONFIRMED" } } };
    });
    await Promise.resolve();
    assert.equal(state.errors.length, 1);
    await state.tick();
    assert.equal(state.bookings[0].status, "CONFIRMED");
    assert.equal(state.timers.size, 0);
});

test("aborts and ignores a booking response delivered after cleanup", async () => {
    let resolve, signal;
    const state = fixture((_path, options) => {
        signal = options.signal;
        return new Promise(done => { resolve = done; });
    });
    state.stop();
    assert.equal(signal.aborted, true);
    resolve({ data: { booking: { id: 7, status: "CONFIRMED" } } });
    await Promise.resolve();
    assert.deepEqual(state.bookings, []);
    assert.equal(state.timers.size, 0);
});

test("stops polling when the booking is unavailable or the session has ended", async () => {
    for (const status of [401, 403, 404]) {
        const state = fixture(async () => { throw { response: { status } }; });
        await Promise.resolve();
        assert.equal(state.timers.size, 0);
        assert.deepEqual(state.errors[0], {
            message: status === 401 ? "Sign in again to check this booking." : "This booking is unavailable.",
            unavailable: true,
        });
        state.stop();
    }
});
