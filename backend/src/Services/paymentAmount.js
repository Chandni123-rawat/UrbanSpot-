const MINIMUM_INR_PAISE = 100;

function toInrPaise(amount) {
    if (typeof amount !== "string" && typeof amount !== "number") {
        throw new RangeError("Payment amount must be a decimal value.");
    }

    const decimal = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(amount));
    if (!decimal) throw new RangeError("Payment amount must have at most two decimal places.");

    // Parse the stored decimal directly to avoid rounding fractional rupees.
    const [, rupees, fraction = ""] = decimal;
    const paise = Number(rupees + fraction.padEnd(2, "0"));
    if (!Number.isSafeInteger(paise) || paise < MINIMUM_INR_PAISE) {
        throw new RangeError("Payment amount is outside the supported INR range.");
    }
    return paise;
}

module.exports = { toInrPaise };
