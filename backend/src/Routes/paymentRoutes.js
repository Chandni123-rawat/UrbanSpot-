function createPaymentRoutes({ Router, authenticate, controller }) {
    const router = Router();
    router.get("/:id/history", authenticate, controller.paymentHistory);
    router.post("/:id/create", authenticate, controller.createPayment);
    router.post("/:id/verify", authenticate, controller.verifyPayment);
    return router;
}

module.exports = { createPaymentRoutes };
