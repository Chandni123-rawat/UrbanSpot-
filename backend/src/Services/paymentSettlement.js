const { paymentTransition } = require("./paymentTransition");
const { toInrPaise } = require("./paymentAmount");

async function settlePayment(client, booking, payment, entity, { bookingError, notifyBooking, reserveRefund }) {
    const transition = paymentTransition(booking, payment, entity);
    if (transition === "conflict") throw bookingError(409, "The payment state conflicts with this reservation.");
    if (transition === "refund" && !reserveRefund) throw bookingError(503, "Late payment processing is unavailable.");
    if (transition === "confirm") {
        let bookingAmount;
        try {
            bookingAmount = toInrPaise(booking.amount);
        } catch (error) {
            if (!(error instanceof RangeError)) throw error;
        }
        if (bookingAmount !== entity.amount) {
            throw bookingError(409, "The captured payment does not match the current booking total.");
        }
    }

    // A conflict on another payment must never authorize a transition on this one.
    const { rowCount } = await client.query(
        `INSERT INTO razorpay_payment_attempts (provider_payment_id, payment_id, status) VALUES ($1,$2,$3)
         ON CONFLICT (provider_payment_id) DO UPDATE SET status =
            CASE WHEN razorpay_payment_attempts.status = 'CAPTURED' THEN 'CAPTURED' ELSE EXCLUDED.status END
         WHERE razorpay_payment_attempts.payment_id = EXCLUDED.payment_id`,
        [entity.id, payment.id, entity.status === "captured" ? "CAPTURED" : "FAILED"]
    );
    if (!rowCount) throw bookingError(409, "Payment attempt belongs to a different order.");
    if (transition === "unchanged") return { booking, payment };

    if (transition === "fail") {
        const { rows: [failed] } = await client.query(
            "UPDATE payments SET status = 'FAILED', razorpay_payment_id = $2 WHERE id = $1 RETURNING *",
            [payment.id, entity.id]
        );
        await notifyBooking(client, booking.id, `payment-failed:${entity.id}`, [
            [booking.seeker_id, "PAYMENT_FAILURE", "Payment unsuccessful",
                `Payment for booking #${booking.id} failed. Retry while the booking hold is active.`],
        ]);
        return { booking, payment: failed };
    }

    const { rows: [paid] } = await client.query(
        `UPDATE payments SET status = 'SUCCESS', razorpay_payment_id = $2,
            transaction_id = $2, captured_at = NOW() WHERE id = $1 RETURNING *`, [payment.id, entity.id]
    );
    if (transition === "confirm") {
        const { rows: [confirmed] } = await client.query(
            `UPDATE bookings SET status = 'CONFIRMED', pass_nonce = COALESCE(pass_nonce, gen_random_uuid())
             WHERE id = $1 RETURNING *`, [booking.id]
        );
        await notifyBooking(client, booking.id, "confirmed", [
            [booking.seeker_id, "BOOKING_CONFIRMED", "Booking confirmed", `Your digital pass for booking #${booking.id} is ready.`],
        ]);
        await notifyBooking(client, booking.id, "payment-success", [
            [booking.seeker_id, "PAYMENT_SUCCESS", "Payment successful", `Payment for booking #${booking.id} was verified.`],
            [booking.owner_id, "PAYMENT_CONFIRMATION", "Booking payment confirmed", `Payment for booking #${booking.id} was verified.`],
        ]);
        return { booking: confirmed, payment: paid };
    }

    if (booking.status === "PENDING_PAYMENT") {
        await client.query("UPDATE bookings SET status = 'EXPIRED' WHERE id = $1", [booking.id]);
        booking = { ...booking, status: "EXPIRED" };
    }
    const reserved = await reserveRefund(client, paid);
    await notifyBooking(client, booking.id, "late-capture", [
        [booking.seeker_id, "PAYMENT_SUCCESS", "Late payment received",
            `Payment for booking #${booking.id} arrived after the reservation ended. A refund was requested.`],
    ]);
    return { booking, payment: reserved, refund: reserved };
}

module.exports = { settlePayment };
