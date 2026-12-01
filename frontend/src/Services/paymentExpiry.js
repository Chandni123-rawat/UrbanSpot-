export function watchPaymentExpiry(holdExpiresAt, onExpire, clock = globalThis, now = Date.now) {
    const expiry = typeof holdExpiresAt === "string" ? Date.parse(holdExpiresAt) : NaN;
    let timer;

    function check() {
        const remaining = expiry - now();
        if (remaining <= 0) onExpire();
        else timer = clock.setTimeout(check, Math.min(remaining, 2_147_483_647));
    }

    if (Number.isFinite(expiry)) check();
    return () => clock.clearTimeout(timer);
}
