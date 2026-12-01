import { loadPaymentCheckout } from "./paymentCheckout.js";

export function createPaymentSession({ api, id, onState, loadCheckout = loadPaymentCheckout }) {
    const abort = new AbortController();
    const options = { signal: abort.signal };
    const path = `/payments/${encodeURIComponent(id)}`;
    let phase = "ready";
    let checkout;
    let verification;
    let generation = 0;

    function update(next, message = "") {
        phase = next;
        onState({ phase, message, canRetryVerification: phase === "pending" && Boolean(verification) });
    }

    function disposeCheckout() {
        const instance = checkout;
        checkout = undefined;
        try {
            instance?.close();
        } catch {
            // Provider teardown must not interrupt booking updates or React cleanup.
        }
    }

    async function verify() {
        if (abort.signal.aborted || !verification || !["checkout", "pending"].includes(phase)) return;
        const current = generation;
        const active = () => !abort.signal.aborted && generation === current;
        update("verifying", "Checking payment with Razorpay…");
        disposeCheckout();
        try {
            const result = await api.post(`${path}/verify`, verification, options);
            if (!active()) return;
            const sameBooking = String(result.data?.booking?.id) === String(id);
            if (result.status === 202) {
                update("pending", "Payment is authorized and awaiting capture.");
            } else if (sameBooking && result.data?.payment?.status === "FAILED") {
                verification = undefined;
                update("error", "Payment was unsuccessful.");
            } else if (sameBooking && result.data.booking.status === "CONFIRMED" && result.data.payment?.status === "SUCCESS") {
                verification = undefined;
                update("success", "Payment verified.");
            } else {
                update("pending", "Payment status is being checked.");
            }
        } catch {
            if (active()) update("pending", "Verification was interrupted. Check the same payment again.");
        }
    }

    async function open() {
        if (abort.signal.aborted || !["ready", "cancelled", "error"].includes(phase)) return;
        const current = ++generation;
        const active = () => !abort.signal.aborted && generation === current;
        update("opening", "Opening Razorpay Checkout…");
        try {
            const Razorpay = await loadCheckout();
            if (!active()) return;
            const { data } = await api.post(`${path}/create`, undefined, options);
            if (!active()) return;
            const order = data?.razorpay;
            if (typeof order?.keyId !== "string" || !order.keyId.startsWith("rzp_test_") ||
                typeof order.orderId !== "string" || !/^order_[a-zA-Z0-9_]+$/.test(order.orderId) ||
                !Number.isSafeInteger(order.amount) || order.amount < 100 || order.currency !== "INR") {
                throw new Error("Invalid payment order.");
            }
            checkout = new Razorpay({
                key: order.keyId,
                order_id: order.orderId,
                amount: order.amount,
                currency: order.currency,
                name: "ParkShare",
                description: `Parking reservation #${id}`,
                modal: { ondismiss() {
                    if (!active() || phase !== "checkout") return;
                    checkout = undefined;
                    update("cancelled", "Checkout closed.");
                } },
                handler: response => {
                    if (!active() || phase !== "checkout") return;
                    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId,
                        razorpay_signature: signature } = response ?? {};
                    if (orderId !== order.orderId || typeof paymentId !== "string" ||
                        paymentId.length > 80 || !/^pay_[a-zA-Z0-9_]+$/.test(paymentId) ||
                        typeof signature !== "string" || signature.length !== 64 || /[^a-f0-9]/i.test(signature)) {
                        update("pending", "Checkout returned incomplete payment details. Check your booking before paying again.");
                        disposeCheckout();
                        return;
                    }
                    verification = {
                        razorpay_order_id: orderId,
                        razorpay_payment_id: paymentId,
                        razorpay_signature: signature,
                    };
                    return verify();
                },
            });
            checkout.on("payment.failed", response => {
                if (!active() || phase !== "checkout") return;
                const paymentId = response?.error?.metadata?.payment_id;
                if (typeof paymentId === "string" && /^pay_[a-zA-Z0-9_]+$/.test(paymentId)) {
                    void api.post(`${path}/attempt`, { paymentId }, options).catch(() => {});
                }
                update("checkout", "Razorpay reported an unsuccessful attempt. You can retry in Checkout.");
            });
            update("checkout", "Checkout in progress…");
            checkout.open();
        } catch {
            if (!active() || !["opening", "checkout"].includes(phase)) return;
            update("error", "Unable to open Razorpay Checkout. Try again.");
            disposeCheckout();
        }
    }

    function close() {
        abort.abort();
        verification = undefined;
        disposeCheckout();
    }

    return { open, close, retryVerification: verify };
}
