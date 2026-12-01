# Payment gateway

The payment tests use Node.js 20 and the built-in test runner. From the repository root, run:

```sh
npm --prefix frontend ci
npm --prefix backend ci
node --test backend/test/payment frontend/test/payment
```

The tests use fixture credentials, an injected Razorpay transport, mocked database queries, and fake checkout callbacks. A standalone Express test binds to loopback and exercises the payment router with test authentication and raw body capture. The suite runs without a database or Razorpay account. The frontend render test uses the existing Vite and React packages.

## Payment HTTP interface

The paths below assume the payment router is mounted at `/api/payments`. Use the existing Express router, booking transaction and error helpers, and authentication middleware when composing the controller and router.

| Route | Authentication and response |
| --- | --- |
| `POST /:id/create` | Booking seeker. Returns `201` for a new order or `200` for an existing order, with `payment` and `razorpay` payloads. Amount is taken from the stored booking. |
| `POST /:id/verify` | Booking seeker. Accepts the three Razorpay checkout fields. A matching authorized payment returns `202`. A settled payment returns booking and payment statuses. |
| `POST /:id/attempt` | Booking seeker. Accepts `{ paymentId }`. Records an attempt only after Razorpay confirms failure. Returns `202` while the provider reports another state. |
| `GET /:id/history` | Booking seeker. Returns `{ payments }` with `Cache-Control: no-store`. |
| `POST /webhook` | Razorpay signature over `req.rawBody`. The route uses the event ID to deduplicate known events in the same transaction as state changes. Unmatched events are acknowledged without recording a deduplication row. |

The frontend payment page receives the booking ID, a stable API client with the supplied `get` and `post` methods, and an optional booking-confirmation callback. The feature router can provide the ID and translate the callback to booking navigation when the shared route is available.

## Settlement and recovery

- Browser verification looks up the order by booking and seeker before validating the HMAC against the stored order ID. It checks the Razorpay payment's ID, order, amount, and currency before interpreting its status. An authorized payment returns `202` without confirming the booking.
- Captures and failed attempts lock the booking before locking its payment. The attempt upsert checks which order owns the provider payment ID. A replay of the settled payment leaves the booking and payment unchanged, and a competing capture is rejected.
- A late capture reserves a refund within the settlement transaction and submits it after commit. If submission fails, the settled response is preserved and a sanitized warning is logged. A recovery process must reconcile the existing reservation with Razorpay before attempting another submission.
- The checkout page can retry verification with the same signed payment details after a timeout or network interruption. The signed details stay in memory and are cleared on teardown. The page keeps new checkout disabled while the result is uncertain.

## Integration dependencies

- **HTTP and identity.** Confirm the Express mount and authenticated booking-seeker identity with the application and accounts contributors. Verify routes using real authentication middleware once available.
- **Booking.** Confirm booking ID type, ownership, hold expiry, amount representation, and state transitions before wiring order creation, verification, and checkout.
- **PostgreSQL.** Establish an approved migration location and the booking foreign key. Prove order and attempt uniqueness, transaction rollback, and webhook replay handling against a disposable database.
- **Webhooks.** Preserve the exact request bytes for verification and keep the webhook signing secret separate from the Razorpay API key secret. Keep secrets server-side.
- **Refunds.** Confirm the cancellation authorization policy and the refund reservation and reconciliation contracts before enabling submissions. An upstream timeout leaves the result uncertain and requires reconciliation before retrying.
- **Checkout.** Confirm the frontend router, API client, booking response, and navigation contracts before registering the payment page. Use Razorpay Test Mode with automatic capture for any approved sandbox exercise.

The accounts branch assigns an integer `req.user.userId`. The admin integration branch anticipates `/api/payments` and renders the payment page under `/payment/:id` without passing props. Its shared entry points need a composition change to provide the dependencies above, including the payment page props and case-correct module paths. The fetched branches still have an empty `backend/database.sql` and lack the booking transaction and refund service implementations needed to verify these contracts.

The modules currently run in isolation. Real PostgreSQL locking, signed webhook delivery through the shared Express parser, and navigation through the application router still depend on these integration contracts.
