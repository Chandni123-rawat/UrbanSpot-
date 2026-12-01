const { toInrPaise } = require("../Services/paymentAmount");
const { isProviderId } = require("../Services/paymentIdentifiers");
const { matchesPayment } = require("../Services/paymentEntity");
const { readAttempt, readVerification } = require("../Services/paymentRequest");
const { verifiesCheckout, verifiesWebhook } = require("../Services/paymentSignature");
const { settlePayment } = require("../Services/paymentSettlement");

const paymentEvents = new Map([["payment.captured", "captured"], ["payment.failed", "failed"]]);
const refundEvents = new Map([["refund.processed", "processed"], ["refund.failed", "failed"], ["refund.created", "pending"]]);

function createPaymentController({
    db, transaction, bookingHandler, bookingError, positiveId, razorpay, keySecret,
    notifyBooking, reserveRefund, submitReservedRefund, webhookSecret, applyRefund, logger = console,
    testCredentials, getWebhookSecret,
}) {
    function requireSeeker(req) {
        const userId = req.user?.userId;
        if (!Number.isSafeInteger(userId) || userId <= 0) {
            throw bookingError(401, "Payment requires an authenticated account.");
        }
        return userId;
    }

    function checkoutAmount(amount) {
        try {
            return toInrPaise(amount);
        } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            throw bookingError(409, "This booking has an invalid payment amount.");
        }
    }

    const createPayment = bookingHandler(async (req, res) => {
        const seeker = requireSeeker(req);
        if (!positiveId(req.params.id)) throw bookingError(400, "Invalid booking ID.");
        const keyId = testCredentials ? testCredentials().key_id : razorpay.keyId;
        const result = await transaction(async client => {
            const { rows: [booking] } = await client.query(
                `SELECT id, amount, status, pass_nonce,
                        expires_at IS NOT NULL AND expires_at <= clock_timestamp() AS expired
                 FROM bookings WHERE id = $1 AND seeker_id = $2 FOR UPDATE`, [req.params.id, seeker]
            );
            if (!booking) throw bookingError(404, "Booking not found.");
            if (booking.status !== "PENDING_PAYMENT" || booking.expired) {
                throw bookingError(409, "The booking is no longer awaiting payment.");
            }

            const amount = checkoutAmount(booking.amount);

            const { rows: [previous] } = await client.query(
                `SELECT id, amount, currency, status, razorpay_order_id FROM payments
                 WHERE booking_id = $1 AND razorpay_order_id IS NOT NULL ORDER BY id DESC LIMIT 1`, [booking.id]
            );
            if (previous) {
                if (!["PENDING", "FAILED"].includes(previous.status)) {
                    throw bookingError(409, "The existing payment cannot be opened in Checkout.");
                }
                if (!isProviderId(previous.razorpay_order_id, "order") ||
                    previous.currency !== "INR" || checkoutAmount(previous.amount) !== amount) {
                    throw bookingError(409, "The existing order does not match the booking total.");
                }
                return { payment: previous, amount, created: false };
            }

            const order = await razorpay.request("/orders", { method: "POST", body: {
                amount, currency: "INR", receipt: `parkshare-${booking.pass_nonce || "booking-" + booking.id}`.slice(0, 40)
            } });
            if (!isProviderId(order?.id, "order") || order.amount !== amount || order.currency !== "INR") {
                throw bookingError(502, "Razorpay returned an unexpected order.");
            }
            const { rows: [payment] } = await client.query(
                `INSERT INTO payments (booking_id, amount, status, payment_method, razorpay_order_id)
                 VALUES ($1,$2,'PENDING','RAZORPAY',$3) RETURNING id, status, amount, razorpay_order_id`,
                [booking.id, booking.amount, order.id]
            );
            const { rows: [hold] } = await client.query(
                "SELECT expires_at IS NOT NULL AND expires_at <= clock_timestamp() AS expired FROM bookings WHERE id = $1",
                [booking.id]
            );
            return { payment, amount, created: true, expired: hold.expired };
        });
        // Keep the provider order associated with the booking even when checkout can no longer open.
        if (result.expired) throw bookingError(409, "The booking is no longer awaiting payment.");
        const { payment, amount, created } = result;
        return res.status(created ? 201 : 200).json({
            payment: { id: payment.id, status: payment.status, amount: payment.amount },
            razorpay: { keyId, orderId: payment.razorpay_order_id, amount, currency: "INR" }
        });
    });
    const paymentHistory = bookingHandler(async (req, res) => {
        const seeker = requireSeeker(req);
        if (!positiveId(req.params.id)) throw bookingError(400, "Invalid booking ID.");
        const { rows: [record] } = await db.query(
            `SELECT COALESCE((
                SELECT json_agg(p ORDER BY p.id DESC)
                FROM (
                    SELECT p.id, p.amount::text AS amount, p.currency, p.status, p.refund_status,
                           p.razorpay_order_id, p.razorpay_payment_id, p.created_at,
                           COALESCE((SELECT json_agg(a ORDER BY a.recorded_at DESC, a.provider_payment_id)
                                     FROM razorpay_payment_attempts a WHERE a.payment_id = p.id), '[]') AS attempts
                    FROM payments p WHERE p.booking_id = b.id
                ) p
            ), '[]') AS payments
            FROM bookings b WHERE b.id = $1 AND b.seeker_id = $2`, [req.params.id, seeker]
        );
        if (!record) throw bookingError(404, "Booking not found.");
        return res.set("Cache-Control", "no-store").json({ payments: record.payments });
    });

    async function applyPayment(client, bookingId, orderId, entity, seeker) {
            const bindings = seeker === undefined ? [bookingId] : [bookingId, seeker];
            const { rows: [booking] } = await client.query(
                `SELECT b.*, ps.owner_id, b.expires_at IS NOT NULL AND b.expires_at <= clock_timestamp() AS expired
                 FROM bookings b JOIN parking_spaces ps ON ps.id = b.parking_space_id
                 WHERE b.id = $1 ${bindings.length === 2 ? "AND b.seeker_id = $2" : ""} FOR UPDATE OF b`, bindings
            );
            if (!booking) throw bookingError(404, "Booking not found.");
            const { rows: [payment] } = await client.query(
                "SELECT * FROM payments WHERE booking_id = $1 AND razorpay_order_id = $2 FOR UPDATE",
                [booking.id, orderId]
            );
            if (!payment) throw bookingError(404, "Payment record not found.");
            if (payment.currency !== "INR" || !matchesPayment(entity, {
                paymentId: entity.id, orderId, amount: checkoutAmount(payment.amount),
            })) throw bookingError(400, "Payment details do not match the booking order.");
            return settlePayment(client, booking, payment, entity, {
                bookingError, notifyBooking, reserveRefund: submitReservedRefund ? reserveRefund : undefined,
            });
    }

    async function submitRefundAfterCommit(result) {
        if (!result?.refund) return;
        try {
            await submitReservedRefund(result.refund);
        } catch {
            // Payment settlement already committed. Recovery must inspect the existing refund reservation.
            logger.warn("Reserved Razorpay refund submission failed after payment settlement.");
        }
    }

    const verifyPayment = bookingHandler(async (req, res) => {
        const seeker = requireSeeker(req);
        const bookingId = req.params.id;
        const input = readVerification(req.body);
        if (!positiveId(bookingId) || !input) throw bookingError(400, "Valid Razorpay payment details are required.");
        const { orderId, paymentId, signature } = input;
        const { rows: [known] } = await db.query(
            `SELECT p.razorpay_order_id, p.amount, p.currency FROM payments p JOIN bookings b ON b.id = p.booking_id
             WHERE b.id = $1 AND b.seeker_id = $2 AND p.razorpay_order_id = $3`, [bookingId, seeker, orderId]
        );
        if (!known) throw bookingError(404, "Payment order not found for this reservation.");
        const secret = testCredentials ? testCredentials().key_secret : keySecret;
        if (!secret) throw bookingError(503, "Payment verification is unavailable.");
        if (!verifiesCheckout(secret, known.razorpay_order_id, paymentId, signature)) {
            throw bookingError(400, "Invalid Razorpay payment signature.");
        }
        const entity = await razorpay.request(`/payments/${encodeURIComponent(paymentId)}`);
        if (entity?.id !== paymentId) throw bookingError(502, "Razorpay returned an unexpected payment.");
        if (known.currency !== "INR" || !matchesPayment(entity, {
            paymentId, orderId: known.razorpay_order_id, amount: checkoutAmount(known.amount),
        })) throw bookingError(400, "Payment details do not match the booking order.");
        if (entity.status === "authorized") {
            return res.status(202).json({ message: "Payment is authorized and awaiting capture." });
        }

        const result = await transaction(client => applyPayment(client, bookingId, orderId, entity, seeker));
        await submitRefundAfterCommit(result);
        return res.json({
            booking: { id: result.booking.id, status: result.booking.status }, payment: { status: result.payment.status },
        });
    });

    const recordFailedAttempt = bookingHandler(async (req, res) => {
        const seeker = requireSeeker(req);
        const bookingId = req.params.id;
        const paymentId = readAttempt(req.body);
        if (!positiveId(bookingId) || !paymentId) throw bookingError(400, "Invalid payment attempt.");
        const { rows: [known] } = await db.query(
            `SELECT p.razorpay_order_id, p.amount, p.currency FROM payments p JOIN bookings b ON b.id = p.booking_id
             WHERE b.id = $1 AND b.seeker_id = $2 AND p.razorpay_order_id IS NOT NULL ORDER BY p.id DESC LIMIT 1`,
            [bookingId, seeker]
        );
        if (!known) throw bookingError(404, "Payment order not found.");
        const entity = await razorpay.request(`/payments/${encodeURIComponent(paymentId)}`);
        if (known.currency !== "INR" || !matchesPayment(entity, {
            paymentId, orderId: known.razorpay_order_id, amount: checkoutAmount(known.amount),
        })) throw bookingError(400, "Payment attempt does not match this order.");
        if (entity.status !== "failed") {
            return res.status(202).json({ message: "Payment status has not been reported as failed." });
        }
        await transaction(client => applyPayment(client, bookingId, known.razorpay_order_id, entity, seeker));
        return res.json({ message: "Failed payment recorded." });
    });

    const razorpayWebhook = bookingHandler(async (req, res) => {
        testCredentials?.();
        const secret = getWebhookSecret ? getWebhookSecret() : webhookSecret;
        if (!secret) throw bookingError(503, "Payment webhook is unavailable.");
        if (!verifiesWebhook(secret, req.rawBody, req.get("x-razorpay-signature"))) {
            throw bookingError(400, "Invalid Razorpay webhook signature.");
        }
        const eventId = req.get("x-razorpay-event-id");
        if (typeof eventId !== "string" || !eventId.trim() || eventId.length > 200) {
            throw bookingError(400, "Missing or invalid Razorpay event ID.");
        }
        let body;
        try {
            body = JSON.parse(req.rawBody.toString("utf8"));
        } catch {
            throw bookingError(400, "Invalid Razorpay webhook payload.");
        }
        if (typeof body?.event !== "string" || !body.event.trim()) {
            throw bookingError(400, "Invalid Razorpay webhook event.");
        }
        const paymentStatus = paymentEvents.get(body.event);
        const refundStatus = refundEvents.get(body.event);
        if (!paymentStatus && !refundStatus) return res.json({ received: true });

        const entity = body.payload?.[refundStatus ? "refund" : "payment"]?.entity;
        if (!isProviderId(entity?.id, refundStatus ? "refund" : "payment") ||
            !Number.isSafeInteger(entity.amount) || entity.amount <= 0 ||
            (refundStatus ? !isProviderId(entity.payment_id, "payment") || (entity.currency != null && entity.currency !== "INR") :
                (!isProviderId(entity.order_id, "order") || entity.status !== paymentStatus || entity.currency !== "INR"))) {
            throw bookingError(400, "Invalid Razorpay event details.");
        }

        const result = await transaction(async client => {
            const { rows: [known] } = refundStatus
                ? await client.query(
                    "SELECT id, booking_id FROM payments WHERE razorpay_payment_id = $1 AND status IN ('SUCCESS','REFUNDED')",
                    [entity.payment_id]
                )
                : await client.query("SELECT booking_id FROM payments WHERE razorpay_order_id = $1", [entity.order_id]);
            // Leave unmatched events unclaimed so a later delivery can be processed.
            if (!known) return;
            const { rowCount } = await client.query(
                "INSERT INTO razorpay_webhook_events(event_id) VALUES ($1) ON CONFLICT DO NOTHING", [eventId]
            );
            if (!rowCount) return;
            if (!refundStatus) return applyPayment(client, known.booking_id, entity.order_id, entity);
            if (!applyRefund) throw bookingError(503, "Refund webhook processing is unavailable.");
            const { rows: [booking] } = await client.query("SELECT id FROM bookings WHERE id = $1 FOR UPDATE", [known.booking_id]);
            if (!booking) throw bookingError(409, "Refund booking is unavailable.");
            const { rows: [payment] } = await client.query(
                "SELECT * FROM payments WHERE id = $1 AND booking_id = $2 FOR UPDATE", [known.id, booking.id]
            );
            if (!payment || !["SUCCESS", "REFUNDED"].includes(payment.status) ||
                payment.razorpay_payment_id !== entity.payment_id || payment.currency !== "INR" ||
                entity.amount > checkoutAmount(payment.amount)) {
                throw bookingError(409, "Refund does not match the captured payment.");
            }
            await applyRefund(client, payment, { ...entity, status: refundStatus });
        });
        await submitRefundAfterCommit(result);
        return res.json({ received: true });
    });

    return { createPayment, paymentHistory, verifyPayment, recordFailedAttempt, razorpayWebhook };
}

let integratedController;
function getIntegratedController() {
    if (integratedController) return integratedController;
    const db = require("../config/db");
    const razorpay = require("../config/razorpay");
    const { transaction, bookingHandler, bookingError } = require("../services/bookingTransaction");
    const { positiveId } = require("../services/parkingValidation");
    const { reserveRefund, applyRefund, submitReservedRefund } = require("../services/refundService");
    const { notifyBooking } = require("../services/notificationService");
    integratedController = createPaymentController({
        db, razorpay, transaction, bookingHandler, bookingError, positiveId,
        reserveRefund, applyRefund, submitReservedRefund, notifyBooking,
        testCredentials: () => razorpay.testCredentials(),
        getWebhookSecret: () => process.env.RAZORPAY_WEBHOOK_SECRET,
    });
    return integratedController;
}

module.exports = { createPaymentController };
for (const name of ["createPayment", "verifyPayment", "razorpayWebhook", "paymentHistory", "recordFailedAttempt"]) {
    Object.defineProperty(module.exports, name, {
        enumerable: true,
        get: () => getIntegratedController()[name],
    });
}
