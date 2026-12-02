const { isProviderId } = require("./paymentIdentifiers");

function matchesPayment(entity, { paymentId, orderId, amount }) {
    return isProviderId(paymentId, "payment") && entity?.id === paymentId &&
        entity.order_id === orderId && entity.amount === amount && entity.currency === "INR";
}

module.exports = { matchesPayment };
