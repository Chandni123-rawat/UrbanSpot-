export function pollPaymentBooking({ api, id, onBooking, onError, intervalMs = 4000, clock = globalThis }) {
    const controller = new AbortController();
    let timer;

    async function refresh() {
        try {
            const { data } = await api.get(`/bookings/${encodeURIComponent(id)}`, { signal: controller.signal });
            if (controller.signal.aborted) return;
            const booking = data?.booking;
            if (!booking || String(booking.id) !== String(id) || typeof booking.status !== "string") {
                throw new Error("Invalid booking response.");
            }
            onBooking(booking);
            if (booking.status !== "PENDING_PAYMENT") return;
        } catch {
            if (controller.signal.aborted) return;
            onError("Could not check booking status. Retrying…");
        }
        if (!controller.signal.aborted) timer = clock.setTimeout(refresh, intervalMs);
    }

    void refresh();
    return () => {
        controller.abort();
        clock.clearTimeout(timer);
    };
}
