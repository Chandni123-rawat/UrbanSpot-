# Payment gateway

The payment helpers use Node.js 20 and the built-in test runner. From the repository root, run:

```sh
node --test backend/test/payment
```

The test suite uses fixture credentials and an injected Razorpay transport. The current suite needs no database, network access, or Razorpay account. It covers decimal INR conversion, provider identifiers, checkout and webhook signatures, and provider transport failures.

## Integration dependencies

- **HTTP and identity.** Confirm the Express mount and authenticated booking-seeker identity with the application and accounts contributors. Verify routes using real authentication middleware once available.
- **Booking.** Confirm booking ID type, ownership, hold expiry, amount representation, and state transitions before wiring order creation, verification, and checkout.
- **PostgreSQL.** Establish an approved migration location and the booking foreign key. Prove order and attempt uniqueness, transaction rollback, and webhook replay handling against a disposable database.
- **Webhooks.** Preserve the exact request bytes for verification and keep the webhook signing secret separate from the Razorpay API key secret. Keep secrets server-side.
- **Refunds.** Confirm the cancellation authorization policy and the refund reservation and reconciliation contracts before enabling submissions. An upstream timeout leaves the result uncertain and requires reconciliation before retrying.
- **Checkout.** Confirm the frontend router, API client, booking response, and navigation contracts before registering the payment page. Use Razorpay Test Mode with automatic capture for any approved sandbox exercise.

The helpers currently run in isolation. The integration tests depend on these application contracts.
