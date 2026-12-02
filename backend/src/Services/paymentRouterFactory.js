function createPaymentRoutes({ Router, authenticate, controller }) {
    const router = Router();
    router.post("/webhook", controller.razorpayWebhook);
    router.get("/:id/history", authenticate, controller.paymentHistory);
    router.post("/:id/create", authenticate, controller.createPayment);
    router.post("/:id/verify", authenticate, controller.verifyPayment);
    router.post("/:id/attempt", authenticate, controller.recordFailedAttempt);
    return router;
}

module.exports = { createPaymentRoutes };
