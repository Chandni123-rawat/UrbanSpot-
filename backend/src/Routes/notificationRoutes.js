const express = require("express");

const authenticate = require("../middleware/authMiddleware");

const {
    getNotifications,
    getUnreadCount,
    markNotificationAsRead,
    markAllNotificationsAsRead
} = require("../controllers/notificationController");
const router = express.Router();

router.get(
    "/",
    authenticate,
    getNotifications
);

router.get("/unread-count", authenticate, getUnreadCount);
router.patch("/read-all", authenticate, markAllNotificationsAsRead);
router.patch(
    "/:id/read",
    authenticate,
    markNotificationAsRead
);

module.exports = router;