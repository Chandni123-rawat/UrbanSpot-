import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import api from "../services/api";
import { formatMoney } from "../services/discovery";
import { pollPaymentBooking } from "../Services/paymentPolling.js";
import { createPaymentSession } from "../Services/paymentSession.js";
import { watchPaymentExpiry } from "../Services/paymentExpiry.js";
import "./booking.css";
import "./payment.css";

const confirmedStatuses = ["CONFIRMED", "ACTIVE", "COMPLETED"];
const canOpen = ["ready", "cancelled", "error"];
export default function Payment() {
    const { id } = useParams();
    const navigate = useNavigate();
    return <BookingPayment key={id} id={id} api={api}
        onConfirmed={() => navigate(`/booking/${encodeURIComponent(id)}`, { replace: true })} />;
}

function BookingPayment({ id, api, onConfirmed }) {
    const [booking, setBooking] = useState(null);
    const [pollError, setPollError] = useState("");
    const [checkout, setCheckout] = useState({ phase: "ready", message: "" });
    const [expiredHold, setExpiredHold] = useState(null);
    const session = useRef(null);
    const payButton = useRef(null);
    const confirmation = useRef(null);

    useEffect(() => {
        const current = createPaymentSession({
            api, id, onState(state) {
                setCheckout(state);
                if (state.phase === "success") void polling.refresh();
            },
        });
        session.current = current;
        const polling = pollPaymentBooking({
            api, id, onError(message, unavailable) {
                setPollError(message);
                if (unavailable) {
                    setBooking(null);
                    current.close();
                }
            },
            onBooking(result) {
                setPollError("");
                setBooking(result);
                if (result.status !== "PENDING_PAYMENT") current.close();
            },
        });
        return () => {
            polling.stop();
            current.close();
            session.current = null;
        };
    }, [api, id]);

    useEffect(() => {
        if (booking && confirmedStatuses.includes(booking.status) && confirmation.current !== booking.id && onConfirmed) {
            confirmation.current = booking.id;
            onConfirmed(booking.id);
        }
    }, [booking, onConfirmed]);

    useEffect(() => {
        if (checkout.phase === "cancelled") payButton.current?.focus();
    }, [checkout.phase]);

    const awaitingPayment = booking?.status === "PENDING_PAYMENT";
    const holdExpiresAt = awaitingPayment ? booking.expires_at : null;
    useEffect(() => watchPaymentExpiry(holdExpiresAt, () => setExpiredHold(holdExpiresAt)), [holdExpiresAt]);
    const holdExpired = Boolean(holdExpiresAt && expiredHold === holdExpiresAt);
    const active = ["opening", "checkout", "verifying"].includes(checkout.phase);
    const bookingPath = `/booking/${encodeURIComponent(id)}`;
    const amount = booking?.amount;
    const hasAmount = (typeof amount === "string" && amount.trim() !== "" || typeof amount === "number") &&
        Number.isFinite(Number(amount));
    const expiry = holdExpiresAt ? new Date(holdExpiresAt) : null;

    return <main className="booking-page payment-page">
        <Link to={bookingPath}>← Booking details</Link>
        <h1>Parking payment</h1>
        {pollError && <p role="status">{pollError}</p>}
        {!booking && !pollError && <p role="status">Loading payment information…</p>}
        {booking && <section className="booking-panel" aria-busy={active}>
            {booking.parking_title && <h2>{booking.parking_title}</h2>}
            <p>Booking #{booking.id}{booking.date && ` · ${booking.date}`}
                {typeof booking.start_time === "string" && typeof booking.end_time === "string" &&
                    ` · ${booking.start_time.slice(0, 5)}–${booking.end_time.slice(0, 5)}`}</p>
            <dl className="booking-fields">
                <div><dt>Total</dt><dd>{hasAmount ? formatMoney(amount) : "Unavailable"}</dd></div>
                {booking.payment_status && <div><dt>Payment status</dt><dd>{booking.payment_status}</dd></div>}
                {expiry && Number.isFinite(expiry.getTime()) && <div><dt>Hold expires</dt>
                    <dd>{expiry.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</dd></div>}
            </dl>
            {awaitingPayment ? <>
                <p>Razorpay Test Mode</p>
                {holdExpired && <p role="status">The payment hold has expired. Check your booking for updates.</p>}
                <div className="payment-actions"><button ref={payButton} className="primary" type="button"
                    disabled={holdExpired || !hasAmount || !canOpen.includes(checkout.phase)}
                    onClick={() => {
                        if (expiry && expiry.getTime() <= Date.now()) {
                            setExpiredHold(holdExpiresAt);
                            return;
                        }
                        void session.current?.open();
                    }}>
                    {active ? "Checkout in progress…" : "Open Razorpay Checkout"}
                </button>
                {checkout.canRetryVerification && <button type="button"
                    onClick={() => { void session.current?.retryVerification(); }}>
                    Check payment status
                </button>}</div>
            </> : <p>{confirmedStatuses.includes(booking.status)
                ? "Your booking is confirmed."
                : `This booking is ${booking.status.toLowerCase().replaceAll("_", " ")}.`}</p>}
        </section>}
        <div className="payment-feedback" role="status">
            {awaitingPayment && checkout.phase !== "error" && checkout.message}
        </div>
        {awaitingPayment && checkout.phase === "error" && <p role="alert">{checkout.message}</p>}
    </main>;
}
