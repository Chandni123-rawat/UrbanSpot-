const patterns = {
    order: /^order_[a-zA-Z0-9_]+$/,
    payment: /^pay_[a-zA-Z0-9_]+$/,
    refund: /^rfnd_[a-zA-Z0-9_]+$/,
};

function isProviderId(value, kind) {
    return typeof value === "string" && value.length <= 80 && Object.hasOwn(patterns, kind)
        && patterns[kind].test(value);
}

module.exports = { isProviderId };
