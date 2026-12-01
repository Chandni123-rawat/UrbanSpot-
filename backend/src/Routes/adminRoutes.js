
const express = require("express");
const authenticate = require("../middleware/authMiddleware");
const authorizeRoles = require("../middleware/roleMiddleware");

const {
    getPendingParkings,
    getAdminOverview,
    getAllUsers,
    getAllParkings,
    getAllBookings,
} = require("../controllers/adminController");

const { approveParking, rejectParking, userDetails, setAccountStatus, setListingStatus, bookingDetails, monitorPayments, getListingReports, reviewListingReport } =
    require("../controllers/adminOperationsController");
const { getAnalytics } = require("../controllers/adminAnalyticsController");

const router = express.Router();
router.use(authenticate, authorizeRoles("admin"));
router.get("/analytics", getAnalytics);
router.get("/users/:id", userDetails);
router.patch("/users/:id/status", setAccountStatus);
router.patch("/parkings/:id/status", setListingStatus);
router.get("/bookings/:id", bookingDetails);
router.get("/payments", monitorPayments);
router.get("/listing-reports", getListingReports);
router.patch("/listing-reports/:id/review", reviewListingReport);

// Parking approval queue
router.get(
    "/parkings/pending",
    getPendingParkings
);

router.patch(
    "/parkings/:id/approve",
    approveParking
);

router.patch(
    "/parkings/:id/reject",
    rejectParking
);
router.get("/overview", getAdminOverview);
router.get(
    "/users",
    getAllUsers
);

router.get(
    "/parkings",
    getAllParkings
);

router.get(
    "/bookings",
    getAllBookings
);

module.exports = router;
