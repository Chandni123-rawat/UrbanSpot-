const { isProviderId } = require("./paymentIdentifiers");

function readVerification(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = body;
    if (!isProviderId(orderId, "order") || !isProviderId(paymentId, "payment") ||
        typeof signature !== "string" || signature.length !== 64 || /[^a-f0-9]/i.test(signature)) return null;
    return { orderId, paymentId, signature };
}

function readAttempt(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    return isProviderId(body.paymentId, "payment") ? body.paymentId : null;
}

module.exports = { readVerification, readAttempt };
