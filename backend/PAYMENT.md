# Payment gateway

The payment tests use Node.js 20 and the built-in test runner. From the repository root, run:

```sh
npm --prefix frontend ci
npm --prefix backend ci
node --test backend/test/payment frontend/test/payment
```

The tests use fixture credentials, an injected Razorpay transport, mocked database queries, and fake checkout callbacks. A standalone Express test binds to loopback and exercises the payment router with test authentication and raw body capture. The suite runs without a database or Razorpay account. The frontend render test uses the existing Vite and React packages.

## Payment HTTP interface

The paths below assume the payment router is mounted at `/api/payments`. The payment routes export the ready-to-mount Express router, and the payment controller exposes the original five named handlers. The integrated handlers use the original authentication, database, booking, notification, and refund modules. Tests can supply fixtures to the payment factories separately.

| Route | Authentication and response |
| --- | --- |
| `POST /:id/create` | Booking seeker. Returns `201` for a new order or `200` for an existing order, with `payment` and `razorpay` payloads. Amount is taken from the stored booking. |
| `POST /:id/verify` | Booking seeker. Accepts the three Razorpay checkout fields. A matching authorized payment returns `202`. A settled payment returns booking and payment statuses. |
| `POST /:id/attempt` | Booking seeker. Accepts `{ paymentId }`. Records an attempt only after Razorpay confirms failure. Returns `202` while the provider reports another state. |
| `GET /:id/history` | Booking seeker. Returns `{ payments }` with `Cache-Control: no-store`. |
| `POST /webhook` | Razorpay signature over `req.rawBody`. The route uses the event ID to deduplicate known events in the same transaction as state changes. Unmatched events are acknowledged without recording a deduplication row. |

The default `Payment.jsx` page reads the booking ID from React Router, calls the shared API client, and replaces the current route with the booking details page when the booking is confirmed, active, or completed. Mount it as `<Payment />` at `/payment/:id`.

The verification request uses `razorpay_order_id`, `razorpay_payment_id`, and `razorpay_signature`. The successful response contains `booking.id`, `booking.status`, and `payment.status`. The create response contains `payment.id`, `payment.status`, `payment.amount`, `razorpay.keyId`, `razorpay.orderId`, `razorpay.amount`, and `razorpay.currency`. The checkout amount is integer paise. Treat `409` as a booking or payment conflict and `502` or `504` as provider failures. A timeout on a write can leave the provider outcome unknown.

## Test-mode configuration

Keep `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` on the server. Integrated requests use the shared Razorpay module's `testCredentials()` and `request()`; checkout verification uses that module's key secret. Use a separate webhook signing secret and subscribe the project test endpoint to `payment.captured`, `payment.failed`, `refund.created`, `refund.processed`, and `refund.failed`.

## Settlement and recovery

- Browser verification looks up the order by booking and seeker before validating the HMAC against the stored order ID. It checks the Razorpay payment's ID, order, amount, and currency before interpreting its status. An authorized payment returns `202` without confirming the booking.
- Captures and failed attempts lock the booking before locking its payment. The attempt upsert checks which order owns the provider payment ID. A replay of the settled payment leaves the booking and payment unchanged, and a competing capture is rejected.
- Order creation holds the booking lock through the provider request and rechecks expiry before returning a new order. If the provider succeeds and the database commit fails, operators need the approved reconciliation procedure before retrying. Captures with a total that no longer matches the locked booking return `409` and require reconciliation before the booking can be confirmed.
- A late capture reserves a refund within the settlement transaction and submits it after commit. If submission fails, the settled response is preserved and a sanitized warning is logged. A recovery process must reconcile the existing reservation with Razorpay before attempting another submission.
- The checkout page can retry verification with the same signed payment details after a timeout or network interruption. The signed details stay in memory and are cleared on teardown. The page keeps new checkout disabled while the result is uncertain.

## Integration dependencies

- **HTTP and identity.** Confirm the Express mount and authenticated booking-seeker identity with the application and accounts contributors. Verify routes using real authentication middleware once available.
- **Booking.** Confirm booking ID type, ownership, hold expiry, amount representation, and state transitions before wiring order creation, verification, and checkout.
- **PostgreSQL.** Establish an approved migration location and the booking foreign key. Prove order and attempt uniqueness, transaction rollback, and webhook replay handling against a disposable database.
- **Webhooks.** Preserve the exact request bytes for verification and keep the webhook signing secret separate from the Razorpay API key secret. Keep secrets server-side.
- **Refunds.** Confirm the cancellation authorization policy and the refund reservation and reconciliation contracts before enabling submissions. An upstream timeout leaves the result uncertain and requires reconciliation before retrying.
- **Checkout.** Confirm the frontend router, API client, booking response, and navigation contracts before registering the payment page. Use Razorpay Test Mode with automatic capture for any approved sandbox exercise.

The accounts branch assigns an integer `req.user.userId` and exports an Axios client using the configured API base URL. The admin integration branch anticipates `/api/payments`, captures raw bytes for the exact webhook path, and renders the payment page under `/payment/:id` without passing props. The current checkout tracks capitalized `Routes` and `Pages` directories, while those shared imports use lowercase paths. Resolve the casing against the integrated project before deploying to a case-sensitive host. The fetched branches still have an empty `backend/database.sql` and lack the booking transaction and refund service implementations needed to verify these contracts.

The modules currently run in isolation. Real PostgreSQL locking, signed webhook delivery through the shared Express parser, and navigation through the application router still depend on these integration contracts.

### Integration checklist

- [ ] Confirm the existing schema against the controller queries. The booking and parking tables must supply booking ownership, status, amount, hold expiry, pass nonce, and parking owner. Payment records must store the booking link, amount and currency, status, provider order and payment IDs, capture time, and refund status. Inventory legacy rows before adding uniqueness constraints.
- [ ] Verify database enforcement of unique provider order IDs, unique attempt provider payment IDs, and unique webhook event IDs. Confirm foreign keys from payments to bookings and attempts to payments. Confirm the refund service's constraints for refund identity, reservation, and duplicate submission. Apply schema changes through the team's approved migration process.
- [ ] Wire the existing transaction wrapper, booking error helpers, ID validator, and notification helper. Verify that thrown errors roll back the webhook claim, state changes, and notifications together. Confirm booking-before-payment lock order across the booking and refund callers. Wire `reserveRefund`, `submitReservedRefund`, and `applyRefund` only after their persistent state and retry semantics are agreed.
- [ ] Mount the composed router at `/api/payments`. Apply the verified-account middleware to every booking-scoped handler and retain the exact signed bytes for the webhook route. Keep the API and webhook credentials server-side and use separate signing secrets. Use the project's own Razorpay Test Mode account and enable automatic capture.
- [ ] Mount the no-props `Payment.jsx` at `/payment/:id`. Verify resolution of the shared API client, discovery formatter and booking styles. Confirm that `GET /api/bookings/:id` returns the booking ID, state, amount, hold expiry, and display fields used by the page.
- [ ] Run the mocked suite and frontend checks. In an approved disposable integration environment, verify order reuse under concurrency, same-booking capture and confirmation, cross-account denial, expired hold behavior, duplicate and out-of-order webhook delivery, rollback and redelivery, and at-most-once refund submission through recovery. Verify keyboard checkout and cancellation, expiry and retry feedback, and confirmation navigation through the mounted page.

Payment history is exposed through the authenticated history route. The supplied checkout page did not render a history list. Unmatched webhook events are acknowledged without being marked processed, so automatic recovery still requires reconciliation or provider redelivery. The current tests simulate rollback and provider responses. Production verification requires the approved schema and real transaction wrapper.
