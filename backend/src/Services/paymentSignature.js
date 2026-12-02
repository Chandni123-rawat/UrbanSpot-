const { createHmac, timingSafeEqual } = require("node:crypto");

function matchesSignature(secret, payload, signature) {
    if (typeof signature !== "string" || signature.length !== 64 || /[^a-fA-F0-9]/.test(signature)) {
        return false;
    }
    const expected = createHmac("sha256", secret).update(payload).digest();
    return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

function verifiesCheckout(secret, storedOrderId, paymentId, signature) {
    return matchesSignature(secret, `${storedOrderId}|${paymentId}`, signature);
}

function verifiesWebhook(secret, rawBody, signature) {
    return Buffer.isBuffer(rawBody) && matchesSignature(secret, rawBody, signature);
}

module.exports = { verifiesCheckout, verifiesWebhook };
