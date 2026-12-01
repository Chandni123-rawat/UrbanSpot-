export function pollPaymentBooking({ api, id, onBooking, onError, intervalMs = 4000, clock = globalThis }) {
    const controller = new AbortController();
    let timer;
    let running = false;
    let finished = false;

    async function refresh() {
        if (running || finished || controller.signal.aborted) return;
        clock.clearTimeout(timer);
        running = true;
        try {
            const { data } = await api.get(`/bookings/${encodeURIComponent(id)}`, { signal: controller.signal });
            if (controller.signal.aborted) return;
            const booking = data?.booking;
            if (!booking || String(booking.id) !== String(id) || typeof booking.status !== "string") {
                throw new Error("Invalid booking response.");
            }
            onBooking(booking);
            if (booking.status !== "PENDING_PAYMENT") {
                finished = true;
                return;
            }
        } catch (error) {
            if (controller.signal.aborted) return;
            const status = error?.response?.status;
            if ([401, 403, 404].includes(status)) {
                finished = true;
                onError(status === 401 ? "Sign in again to check this booking." : "This booking is unavailable.", true);
                return;
            }
            onError("Could not check booking status. Retrying…");
        } finally {
            running = false;
        }
        if (!controller.signal.aborted) timer = clock.setTimeout(refresh, intervalMs);
    }

    void refresh();
    function stop() {
        controller.abort();
        clock.clearTimeout(timer);
    }
    return { stop, refresh };
}
