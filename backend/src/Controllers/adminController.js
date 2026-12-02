
const db = require("../config/db");

// ==================== EXISTING PAYOUT FUNCTIONS ====================

const getPendingParkings = async (req, res) => {
    try {
        const result = await db.query(
            `SELECT
                ps.id,
                ps.owner_id,
                ps.title,
                ps.description,
                ps.address,
                ps.latitude,
                ps.longitude,
                ps.price_per_hour,
                ps.is_available,
                ps.photos,
                ps.approval_status,
                ps.rejection_reason,
                ps.created_at,
                u.name AS owner_name,
                u.email AS owner_email,
                u.phone AS owner_phone
             FROM parking_spaces ps
             JOIN users u ON u.id = ps.owner_id
             WHERE ps.approval_status = 'PENDING' AND ps.archived_at IS NULL
             ORDER BY ps.created_at ASC`
        );

        return res.status(200).json({
            message: "Pending parking listings fetched successfully",
            parkings: result.rows
        });
    } catch (error) {
        console.error("Get pending parkings error:", error);
        return res.status(500).json({
            message: "Unable to fetch pending parking listings"
        });
    }
};

// Approve a pending parking listing
const getAdminOverview = async (req, res) => {
    try {
        const [
            usersResult,
            parkingsResult,
            bookingsResult,
            paymentsResult,
            revenueResult
        ] = await Promise.all([
            // Total users and role-wise counts
            db.query(`
                SELECT
                    COUNT(*)::integer AS total,
                    COUNT(*) FILTER (
                        WHERE role = 'seeker'
                    )::integer AS seekers,
                    COUNT(*) FILTER (
                        WHERE role = 'owner'
                    )::integer AS owners,
                    COUNT(*) FILTER (
                        WHERE role = 'both'
                    )::integer AS both_roles,
                    COUNT(*) FILTER (
                        WHERE role = 'admin'
                    )::integer AS admins
                FROM users
            `),

            // Parking listing counts
            db.query(`
                SELECT
                    COUNT(*)::integer AS total,
                    COUNT(*) FILTER (
                        WHERE approval_status = 'PENDING'
                    )::integer AS pending,
                    COUNT(*) FILTER (
                        WHERE approval_status = 'APPROVED'
                    )::integer AS approved,
                    COUNT(*) FILTER (WHERE p.approval_status = 'REJECTED')::integer AS rejected,
                    COUNT(*) FILTER (WHERE p.approval_status = 'APPROVED' AND p.is_available
                        AND p.admin_deactivated_at IS NULL AND u.account_status = 'ACTIVE')::integer AS active
                FROM parking_spaces p JOIN users u ON u.id = p.owner_id WHERE p.archived_at IS NULL
            `),

            // Booking counts
            db.query(`
                SELECT
                    COUNT(*)::integer AS total,
                    COUNT(*) FILTER (
                        WHERE status = 'PENDING_PAYMENT'
                    )::integer AS pending_payment,
                    COUNT(*) FILTER (
                        WHERE status = 'CONFIRMED'
                    )::integer AS confirmed,
                    COUNT(*) FILTER (
                        WHERE status = 'ACTIVE'
                    )::integer AS active,
                    COUNT(*) FILTER (
                        WHERE status = 'COMPLETED'
                    )::integer AS completed,
                    COUNT(*) FILTER (
                        WHERE status = 'CANCELLED'
                    )::integer AS cancelled,
                    COUNT(*) FILTER (
                        WHERE status = 'PAYMENT_FAILED'
                    )::integer AS payment_failed,
                    COUNT(*) FILTER (
                        WHERE status = 'EXPIRED'
                    )::integer AS expired
                FROM bookings
            `),

            // Payment totals
            db.query(`
                SELECT
                    COUNT(*) FILTER (
                        WHERE status = 'SUCCESS'
                    )::integer AS successful_count,
                    COALESCE(
                        SUM(amount) FILTER (
                            WHERE status = 'SUCCESS'
                        ), 0
                    ) AS successful_amount,
                    COUNT(*) FILTER (
                        WHERE status = 'PENDING'
                    )::integer AS pending_count,
                    COUNT(*) FILTER (
                        WHERE status = 'FAILED'
                    )::integer AS failed_count,
                    COUNT(*) FILTER (
                        WHERE status = 'REFUNDED'
                    )::integer AS refunded_count,
                    COALESCE(
                        SUM(amount) FILTER (
                            WHERE status = 'REFUNDED'
                        ), 0
                    ) AS refunded_amount
                FROM payments
            `),
            db.query("SELECT COALESCE(SUM(platform_fee),0) AS revenue FROM wallet_settlements")
        ]);

        return res.status(200).json({
            message: "Admin overview fetched successfully",
            overview: {
                users: usersResult.rows[0],
                parkings: parkingsResult.rows[0],
                bookings: bookingsResult.rows[0],
                payments: paymentsResult.rows[0],
                revenue: revenueResult.rows[0].revenue
            }
        });

    } catch (error) {
        console.error("Admin overview error:", error);

        return res.status(500).json({
            message: "Unable to fetch admin overview"
        });
    }
};


const getAllUsers = async (req, res) => {
    try {
        const result = await db.query(`
            SELECT
                id,
                name,
                email,
                phone,
                role,
                verification_status,
                account_status,
                created_at
            FROM users
            ORDER BY created_at DESC
        `);

        return res.status(200).json({
            message: "Users fetched successfully",
            users: result.rows
        });
    } catch (error) {
        console.error("Admin get users error:", error);
        return res.status(500).json({
            message: "Unable to fetch users"
        });
    }
};


const getAllParkings = async (req, res) => {
    try {
        const result = await db.query(`
            SELECT
                ps.id,
                ps.title,
                ps.address,
                ps.price_per_hour,
                ps.is_available,
                ps.approval_status,
                ps.rejection_reason,
                ps.created_at,
                ps.owner_id, ps.description, ps.photos, ps.capacity, ps.vehicle_types, ps.latitude, ps.longitude,
                ps.admin_deactivated_at, ps.archived_at, u.account_status AS owner_account_status,
                u.name AS owner_name,
                u.email AS owner_email
            FROM parking_spaces ps
            JOIN users u ON u.id = ps.owner_id
            ORDER BY ps.created_at DESC
        `);

        return res.status(200).json({
            message: "Parkings fetched successfully",
            parkings: result.rows
        });
    } catch (error) {
        console.error("Admin get parkings error:", error);
        return res.status(500).json({
            message: "Unable to fetch parkings"
        });
    }
};


const getAllBookings = async (req, res) => {
    try {
        const result = await db.query(`
            SELECT
                b.id,
                b.seeker_id,
                seeker.name AS seeker_name,
                seeker.email AS seeker_email,
                b.parking_space_id,
                ps.title AS parking_title,
                ps.address AS parking_address,
                ps.owner_id,
                owner.name AS owner_name,
                b.date::text AS date,
                b.start_time,
                b.end_time,
                b.amount,
                b.status,
                b.created_at
            FROM bookings b
            JOIN users seeker ON seeker.id = b.seeker_id
            JOIN parking_spaces ps ON ps.id = b.parking_space_id
            JOIN users owner ON owner.id = ps.owner_id
            ORDER BY b.created_at DESC
        `);

        return res.status(200).json({
            message: "Bookings fetched successfully",
            bookings: result.rows
        });
    } catch (error) {
        console.error("Admin get bookings error:", error);
        return res.status(500).json({
            message: "Unable to fetch bookings"
        });
    }
};



module.exports = { getPendingParkings, getAdminOverview, getAllUsers, getAllParkings, getAllBookings };
