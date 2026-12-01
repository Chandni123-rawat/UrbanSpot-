import { loadPaymentCheckout } from "./paymentCheckout.js";

export function createPaymentSession({ api, id, onState, loadCheckout = loadPaymentCheckout }) {
    const abort = new AbortController();
    const options = { signal: abort.signal };
    const path = `/payments/${encodeURIComponent(id)}`;
    let phase = "ready";
    let checkout;
    let generation = 0;

    function update(next, message = "") {
        phase = next;
        onState({ phase, message });
    }

    async function open() {
        if (abort.signal.aborted || !["ready", "cancelled", "error"].includes(phase)) return;
        const current = ++generation;
        const active = () => !abort.signal.aborted && generation === current;
        update("opening", "Opening Razorpay Checkout…");
        try {
            const { data } = await api.post(`${path}/create`, undefined, options);
            if (!active()) return;
            const order = data?.razorpay;
            if (typeof order?.keyId !== "string" || !order.keyId.startsWith("rzp_test_") ||
                typeof order.orderId !== "string" || !/^order_[a-zA-Z0-9_]+$/.test(order.orderId) ||
                !Number.isSafeInteger(order.amount) || order.amount < 100 || order.currency !== "INR") {
                throw new Error("Invalid payment order.");
            }
            const Razorpay = await loadCheckout();
            if (!active()) return;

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
                handler: async response => {
                    if (!active() || phase !== "checkout") return;
                    update("verifying", "Checking payment with Razorpay…");
                    try {
                        const result = await api.post(`${path}/verify`, response, options);
                        if (!active()) return;
                        if (result.status === 202) update("pending", "Payment is authorized and awaiting capture.");
                        else if (result.data?.payment?.status === "FAILED") update("error", "Payment was unsuccessful.");
                        else if (result.data?.booking?.status === "CONFIRMED") update("success", "Payment verified.");
                        else update("pending", "Payment status is being checked.");
                    } catch {
                        if (active()) update("pending", "Verification is pending. Check your booking before paying again.");
                    }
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
            const failedCheckout = checkout;
            checkout = undefined;
            update("error", "Unable to open Razorpay Checkout. Try again.");
            failedCheckout?.close();
        }
    }

    function close() {
        abort.abort();
        checkout?.close();
        checkout = undefined;
    }

    return { open, close };
}
