const db = require("../config/db");
const { bookingHandler } = require("../services/bookingTransaction");

const getAnalytics = bookingHandler(async (req, res) => {
    const [monthly, locations] = await Promise.all([
        db.query(`WITH months AS (
            SELECT generate_series(date_trunc('month', CURRENT_DATE) - interval '11 months',
                date_trunc('month', CURRENT_DATE), interval '1 month') AS month
        ), booking_stats AS (
            SELECT date_trunc('month', created_at) AS month, COUNT(*)::int AS bookings,
                COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
                COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled
            FROM bookings GROUP BY 1
        ), user_stats AS (
            SELECT date_trunc('month', created_at) AS month, COUNT(*)::int AS registrations FROM users GROUP BY 1
        ), fees AS (
            SELECT date_trunc('month', created_at) AS month, SUM(platform_fee)::float AS revenue FROM wallet_settlements GROUP BY 1
        ), notices AS (
            SELECT date_trunc('month', created_at) AS month, COUNT(*)::int AS notifications FROM notifications GROUP BY 1
        ), actions AS (
            SELECT date_trunc('month', created_at) AS month, COUNT(*)::int AS admin_actions FROM admin_action_logs GROUP BY 1
        )
        SELECT to_char(m.month,'YYYY-MM') AS month, COALESCE(bookings,0) AS bookings,
            COALESCE(completed,0) AS completed, COALESCE(cancelled,0) AS cancelled,
            COALESCE(registrations,0) AS registrations, COALESCE(revenue,0) AS revenue,
            COALESCE(notifications,0) AS notifications, COALESCE(admin_actions,0) AS admin_actions
        FROM months m LEFT JOIN booking_stats USING (month) LEFT JOIN user_stats USING (month)
          LEFT JOIN fees USING (month) LEFT JOIN notices USING (month) LEFT JOIN actions USING (month) ORDER BY m.month`),
        db.query(`SELECT p.address AS location, COUNT(*)::int AS bookings FROM bookings b
            JOIN parking_spaces p ON p.id = b.parking_space_id WHERE b.status IN ('CONFIRMED','ACTIVE','COMPLETED')
            GROUP BY p.address ORDER BY bookings DESC, location LIMIT 8`),
        db.query(`SELECT name, COUNT(*)::int AS count FROM (
            SELECT CASE WHEN p.archived_at IS NOT NULL THEN 'Archived'
                WHEN p.approval_status = 'PENDING' THEN 'Pending approval'
                WHEN p.approval_status = 'REJECTED' THEN 'Rejected'
                WHEN p.is_available AND p.admin_deactivated_at IS NULL AND u.account_status = 'ACTIVE' THEN 'Active'
                ELSE 'Inactive' END AS name FROM parking_spaces p JOIN users u ON u.id = p.owner_id
        ) states GROUP BY name ORDER BY name`)
    ]);
    res.json({ monthly: monthly.rows, locations: locations.rows });
});

module.exports = { getAnalytics };
