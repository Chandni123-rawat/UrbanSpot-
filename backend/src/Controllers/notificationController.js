const db = require("../config/db");
const { positiveId } = require("../services/parkingValidation");
const { bookingHandler, bookingError } = require("../services/bookingTransaction");

async function countUnread(userId) {
    const { rows: [{ unread_count }] } = await db.query(
        "SELECT COUNT(*)::int AS unread_count FROM notifications WHERE user_id = $1 AND is_read = false", [userId]
    );
    return unread_count;
}

const getUnreadCount = bookingHandler(async (req, res) => {
    res.set("Cache-Control", "no-store").json({ unreadCount: await countUnread(req.user.userId) });
});

const getNotifications = bookingHandler(async (req, res) => {
    const { before } = req.query;
    if (before !== undefined && (typeof before !== "string" || !positiveId(before))) throw bookingError(400, "Invalid notification cursor.");
    const userId = req.user.userId;
    const [{ rows }, unreadCount] = await Promise.all([db.query(
        `SELECT id, type, title, message, is_read, booking_id, created_at FROM notifications
         WHERE user_id = $1 AND ($2::int IS NULL OR id < $2) ORDER BY id DESC LIMIT 31`, [userId, before ?? null]
    ), countUnread(userId)]);
    const notifications = rows.slice(0, 30);
    const next = rows.length > 30 ? notifications.at(-1).id : null;
    res.set("Cache-Control", "no-store").json({ notifications, unreadCount, next });
});

const markNotificationAsRead = bookingHandler(async (req, res) => {
    if (!positiveId(req.params.id)) throw bookingError(400, "Invalid notification ID.");
    const userId = req.user.userId;
    const { rows: [notification] } = await db.query(
        `UPDATE notifications SET is_read = true WHERE id = $1 AND user_id = $2
         RETURNING id,type,title,message,is_read,booking_id,created_at`, [req.params.id, userId]
    );
    if (!notification) throw bookingError(404, "Notification not found.");
    res.json({ notification, unreadCount: await countUnread(userId) });
});

const markAllNotificationsAsRead = bookingHandler(async (req, res) => {
    const userId = req.user.userId;
    const { rowCount } = await db.query("UPDATE notifications SET is_read = true WHERE user_id = $1 AND is_read = false", [userId]);
    res.json({ updatedCount: rowCount, unreadCount: await countUnread(userId) });
});

module.exports = { getNotifications, getUnreadCount, markNotificationAsRead, markAllNotificationsAsRead };
