const assert = require("node:assert/strict");
const { test } = require("node:test");
const { toInrPaise } = require("../../src/Services/paymentAmount");

test("converts stored INR amounts to exact integer paise", () => {
    assert.equal(toInrPaise("1.00"), 100);
    assert.equal(toInrPaise("10.1"), 1010);
    assert.equal(toInrPaise("12.29"), 1229);
    assert.equal(toInrPaise(15), 1500);
    assert.equal(toInrPaise("90071992547409.91"), Number.MAX_SAFE_INTEGER);
});

test("rejects invalid INR amounts without coercing or rounding them", () => {
    for (const amount of [null, true, [], "", " 10", "1\n", "1e2", "-1", "0.99", "1.001",
        "90071992547409.92", Infinity, NaN]) {
        assert.throws(() => toInrPaise(amount), RangeError, String(amount));
    }
});
