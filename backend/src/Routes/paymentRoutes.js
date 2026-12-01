function createPaymentRoutes({ Router, authenticate, controller }) {
    const router = Router();
    router.post("/:id/create", authenticate, controller.createPayment);
    return router;
}

module.exports = { createPaymentRoutes };
