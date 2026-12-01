function paymentTransition(booking, payment, entity) {
    if (entity.status !== "captured" && entity.status !== "failed") return "conflict";
    if (payment.status === "SUCCESS" || payment.status === "REFUNDED") {
        return entity.status === "captured" && payment.razorpay_payment_id !== entity.id
            ? "conflict" : "unchanged";
    }
    if (!["PENDING", "FAILED"].includes(payment.status)) return "conflict";
    if (entity.status === "failed") {
        return payment.status === "FAILED" && payment.razorpay_payment_id === entity.id ? "unchanged" : "fail";
    }
    if (booking.status === "PENDING_PAYMENT" && !booking.expired) return "confirm";
    if (["PENDING_PAYMENT", "EXPIRED", "CANCELLED", "PAYMENT_FAILED"].includes(booking.status)) return "refund";
    return "conflict";
}

module.exports = { paymentTransition };
