const CHECKOUT_URL = "https://checkout.razorpay.com/v1/checkout.js";
let pending;

export function loadPaymentCheckout({ browser = window, timeoutMs = 10000 } = {}) {
    if (typeof browser.Razorpay === "function") return Promise.resolve(browser.Razorpay);
    if (pending) return pending;

    pending = new Promise((resolve, reject) => {
        const script = browser.document.createElement("script");
        script.src = CHECKOUT_URL;
        script.async = true;
        const timer = browser.setTimeout(() => finish(), timeoutMs);

        function finish(checkout) {
            browser.clearTimeout(timer);
            script.onload = null;
            script.onerror = null;
            if (typeof checkout === "function") {
                resolve(checkout);
                return;
            }
            script.remove();
            reject(new Error("Razorpay Checkout could not load."));
        }
        script.onload = () => finish(browser.Razorpay);
        script.onerror = () => finish();
        try {
            browser.document.head.append(script);
        } catch {
            finish();
        }
    }).finally(() => { pending = undefined; });

    return pending;
}
