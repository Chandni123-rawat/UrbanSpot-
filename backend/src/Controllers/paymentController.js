const { toInrPaise } = require("../Services/paymentAmount");
const { isProviderId } = require("../Services/paymentIdentifiers");
const { matchesPayment } = require("../Services/paymentEntity");
const { readAttempt, readVerification } = require("../Services/paymentRequest");
const { verifiesCheckout } = require("../Services/paymentSignature");
const { settlePayment } = require("../Services/paymentSettlement");

function createPaymentController({
    db, transaction, bookingHandler, bookingError, positiveId, razorpay, keySecret,
    notifyBooking, reserveRefund, submitReservedRefund,
}) {
    function checkoutAmount(amount) {
        try {
            return toInrPaise(amount);
        } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            throw bookingError(409, "This booking has an invalid payment amount.");
        }
    }

    const createPayment = bookingHandler(async (req, res) => {
        if (!positiveId(req.params.id)) throw bookingError(400, "Invalid booking ID.");
        const { keyId } = razorpay;
        const result = await transaction(async client => {
            const { rows: [booking] } = await client.query(
                `SELECT id, amount, status, pass_nonce,
                        expires_at IS NOT NULL AND expires_at <= clock_timestamp() AS expired
                 FROM bookings WHERE id = $1 AND seeker_id = $2 FOR UPDATE`, [req.params.id, req.user.userId]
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
            return { payment, amount, created: true };
        });
        const { payment, amount, created } = result;
        return res.status(created ? 201 : 200).json({
            payment: { id: payment.id, status: payment.status, amount: payment.amount },
            razorpay: { keyId, orderId: payment.razorpay_order_id, amount, currency: "INR" }
        });
    });
    const paymentHistory = bookingHandler(async (req, res) => {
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
            FROM bookings b WHERE b.id = $1 AND b.seeker_id = $2`, [req.params.id, req.user.userId]
        );
        if (!record) throw bookingError(404, "Booking not found.");
        return res.set("Cache-Control", "no-store").json({ payments: record.payments });
    });

    async function applyOwnedPayment(bookingId, seeker, orderId, entity) {
        return transaction(async client => {
            const { rows: [booking] } = await client.query(
                `SELECT b.*, ps.owner_id, b.expires_at IS NOT NULL AND b.expires_at <= clock_timestamp() AS expired
                 FROM bookings b JOIN parking_spaces ps ON ps.id = b.parking_space_id
                 WHERE b.id = $1 AND b.seeker_id = $2 FOR UPDATE OF b`, [bookingId, seeker]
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
        });
    }

    const verifyPayment = bookingHandler(async (req, res) => {
        const bookingId = req.params.id;
        const input = readVerification(req.body);
        if (!positiveId(bookingId) || !input) throw bookingError(400, "Valid Razorpay payment details are required.");
        const { orderId, paymentId, signature } = input;
        const { rows: [known] } = await db.query(
            `SELECT p.razorpay_order_id, p.amount, p.currency FROM payments p JOIN bookings b ON b.id = p.booking_id
             WHERE b.id = $1 AND b.seeker_id = $2 AND p.razorpay_order_id = $3`, [bookingId, req.user.userId, orderId]
        );
        if (!known) throw bookingError(404, "Payment order not found for this reservation.");
        if (!keySecret) throw bookingError(503, "Payment verification is unavailable.");
        if (!verifiesCheckout(keySecret, known.razorpay_order_id, paymentId, signature)) {
            throw bookingError(400, "Invalid Razorpay payment signature.");
        }
        const entity = await razorpay.request(`/payments/${encodeURIComponent(paymentId)}`);
        if (known.currency !== "INR" || !matchesPayment(entity, {
            paymentId, orderId: known.razorpay_order_id, amount: checkoutAmount(known.amount),
        })) throw bookingError(400, "Payment details do not match the booking order.");
        if (entity.status === "authorized") {
            return res.status(202).json({ message: "Payment is authorized and awaiting capture." });
        }

        const result = await applyOwnedPayment(bookingId, req.user.userId, orderId, entity);
        if (result.refund) await submitReservedRefund(result.refund);
        return res.json({
            booking: { id: result.booking.id, status: result.booking.status }, payment: { status: result.payment.status },
        });
    });

    const recordFailedAttempt = bookingHandler(async (req, res) => {
        const bookingId = req.params.id;
        const paymentId = readAttempt(req.body);
        if (!positiveId(bookingId) || !paymentId) throw bookingError(400, "Invalid payment attempt.");
        const { rows: [known] } = await db.query(
            `SELECT p.razorpay_order_id, p.amount, p.currency FROM payments p JOIN bookings b ON b.id = p.booking_id
             WHERE b.id = $1 AND b.seeker_id = $2 AND p.razorpay_order_id IS NOT NULL ORDER BY p.id DESC LIMIT 1`,
            [bookingId, req.user.userId]
        );
        if (!known) throw bookingError(404, "Payment order not found.");
        const entity = await razorpay.request(`/payments/${encodeURIComponent(paymentId)}`);
        if (known.currency !== "INR" || !matchesPayment(entity, {
            paymentId, orderId: known.razorpay_order_id, amount: checkoutAmount(known.amount),
        })) throw bookingError(400, "Payment attempt does not match this order.");
        if (entity.status !== "failed") {
            return res.status(202).json({ message: "Payment status has not been reported as failed." });
        }
        await applyOwnedPayment(bookingId, req.user.userId, known.razorpay_order_id, entity);
        return res.json({ message: "Failed payment recorded." });
    });

    return { createPayment, paymentHistory, verifyPayment, recordFailedAttempt };
}

module.exports = { createPaymentController };
