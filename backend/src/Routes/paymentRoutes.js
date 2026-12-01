const { Router } = require("express");
const authenticate = require("../middleware/authMiddleware");
const controller = require("../Controllers/paymentController");
const { createPaymentRoutes } = require("../Services/paymentRouterFactory");

module.exports = createPaymentRoutes({ Router, authenticate, controller });
