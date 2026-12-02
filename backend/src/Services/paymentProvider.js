const API = "https://api.razorpay.com/v1";

function createPaymentProvider({ keyId, keySecret, fetchImpl = fetch, timeoutMs = 5000 }) {
    if (typeof keyId !== "string" || !keyId.startsWith("rzp_test_") || keyId.length <= 9 ||
        typeof keySecret !== "string" || !keySecret.trim()) {
        throw new Error("Razorpay test credentials are required.");
    }

    const authorization = "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64");

    async function request(path, { method = "GET", body } = {}) {
        const signal = AbortSignal.timeout(timeoutMs);
        try {
            const response = await fetchImpl(API + path, {
                method,
                signal,
                redirect: "error",
                headers: { authorization, "content-type": "application/json" },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
            if (!response.ok) {
                // Release error response streams without reading or reporting their contents.
                void response.body?.cancel().catch(() => {});
                throw new Error("Provider HTTP error");
            }
            const payload = await response.json();
            if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
                throw new Error("Invalid provider response");
            }
            return payload;
        } catch {
            const timedOut = signal.aborted;
            const error = new Error(timedOut ? "Razorpay did not respond in time." : "Razorpay request failed.");
            error.status = timedOut ? 504 : 502;
            throw error;
        }
    }

    return { keyId, request };
}

module.exports = { createPaymentProvider };
