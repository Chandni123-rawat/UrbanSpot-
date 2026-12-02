const db = require("../config/db");
const { positiveId } = require("../services/parkingValidation");
const { transaction, bookingError, bookingHandler } = require("../services/bookingTransaction");
const { createNotification } = require("../services/notificationService");

const userFields = "id, name, email, phone, role, account_status, verification_status, bio, created_at";
const paymentFields = `p.id, p.booking_id, p.amount, p.currency, p.status, p.payment_method, p.refund_status,
    p.refund_amount, p.razorpay_order_id, p.razorpay_payment_id, p.razorpay_refund_id,
    p.created_at, p.captured_at, p.refunded_at,
    COALESCE((SELECT json_agg(a ORDER BY a.recorded_at DESC) FROM razorpay_payment_attempts a WHERE a.payment_id = p.id), '[]') AS attempts`;

function idParam(req) {
    if (!positiveId(req.params.id)) throw bookingError(400, "Invalid ID.");
    return Number(req.params.id);
}

async function audit(client, admin, action, target, metadata) {
    await client.query(
        "INSERT INTO admin_action_logs (admin_id,target_user_id,action,metadata) VALUES ($1,$2,$3,$4)",
        [admin, target, action, JSON.stringify(metadata)]
    );
}

const userDetails = bookingHandler(async (req, res) => {
    const { rows: [user] } = await db.query(
        `SELECT ${userFields}, (SELECT COUNT(*)::int FROM bookings b WHERE b.seeker_id = u.id) AS booking_count,
          (SELECT COUNT(*)::int FROM parking_spaces p WHERE p.owner_id = u.id AND p.archived_at IS NULL) AS listing_count
         FROM users u WHERE id = $1`, [idParam(req)]
    );
    if (!user) throw bookingError(404, "User not found.");
    res.json({ user });
});

const setAccountStatus = bookingHandler(async (req, res) => {
    const id = idParam(req);
    const { active } = req.body;
    if (typeof active !== "boolean") throw bookingError(400, "Specify whether the account should be active.");
    const user = await transaction(async client => {
        const { rows: [target] } = await client.query("SELECT role,account_status FROM users WHERE id = $1 FOR UPDATE", [id]);
        if (!target) throw bookingError(404, "User not found.");
        if (target.role === "admin") throw bookingError(403, "Admin accounts cannot be changed here.");
        const next = active ? "ACTIVE" : "DEACTIVATED";
        if (target.account_status !== next) {
            await client.query("UPDATE users SET account_status = $2, refresh_token = NULL WHERE id = $1", [id, next]);
            await audit(client, req.user.userId, active ? "ACCOUNT_ACTIVATED" : "ACCOUNT_DEACTIVATED", id, {});
        }
        const { rows: [updated] } = await client.query(`SELECT ${userFields} FROM users WHERE id = $1`, [id]);
        return updated;
    });
    res.json({ user, message: active ? "Account activated." : "Account deactivated and sessions ended." });
});

const setListingStatus = bookingHandler(async (req, res) => {
    const id = idParam(req);
    const { active } = req.body;
    if (typeof active !== "boolean") throw bookingError(400, "Specify whether the administrative block should be removed.");
    const parking = await transaction(async client => {
        const { rows: [current] } = await client.query(
            "SELECT id,owner_id,title,admin_deactivated_at FROM parking_spaces WHERE id = $1 AND archived_at IS NULL FOR UPDATE", [id]
        );
        if (!current) throw bookingError(404, "Listing not found.");
        if (Boolean(current.admin_deactivated_at) === active) {
            await client.query(
                "UPDATE parking_spaces SET admin_deactivated_at = CASE WHEN $2::boolean THEN NULL ELSE NOW() END WHERE id = $1", [id, active]
            );
            await audit(client, req.user.userId, active ? "LISTING_RESTORED" : "LISTING_DEACTIVATED", current.owner_id, { parkingId: id });
            await createNotification(current.owner_id, "LISTING_MODERATION", active ? "Listing block lifted" : "Listing deactivated",
                `ParkShare reviewed your listing: ${current.title}.`, { client });
        }
        const { rows: [updated] } = await client.query(
            "SELECT id,admin_deactivated_at,is_available,approval_status FROM parking_spaces WHERE id = $1", [id]
        );
        return updated;
    });
    res.json({ parking, message: active ? "Administrative block removed." : "Listing deactivated." });
});

const bookingDetails = bookingHandler(async (req, res) => {
    const id = idParam(req);
    const { rows: [booking] } = await db.query(
        `SELECT b.id,b.status,b.amount,b.date::text AS date,b.start_time,b.end_time,b.created_at,b.expires_at,
                b.checkin_time,b.checkout_time,b.parking_space_id,p.title AS parking_title,p.address,
                s.name AS seeker_name,s.email AS seeker_email,u.name AS owner_name,
                COALESCE(b.vehicle_number_snapshot,v.vehicle_number) AS vehicle_number,v.vehicle_type
         FROM bookings b JOIN parking_spaces p ON p.id = b.parking_space_id
         JOIN users s ON s.id = b.seeker_id JOIN users u ON u.id = p.owner_id
         LEFT JOIN vehicles v ON v.id = b.vehicle_id WHERE b.id = $1`, [id]
    );
    if (!booking) throw bookingError(404, "Booking not found.");
    const { rows: payments } = await db.query(
        `SELECT ${paymentFields} FROM payments p WHERE p.booking_id = $1 ORDER BY p.id DESC`, [id]
    );
    res.json({ booking, payments });
});

const monitorPayments = bookingHandler(async (req, res) => {
    const { rows: payments } = await db.query(
        `SELECT ${paymentFields}, u.name AS customer_name, s.title AS parking_title
         FROM payments p JOIN bookings b ON b.id = p.booking_id JOIN users u ON u.id = b.seeker_id
         JOIN parking_spaces s ON s.id = b.parking_space_id ORDER BY p.id DESC`
);
    res.json({ payments });
});

const getListingReports = bookingHandler(async (req, res) => {
    const { rows } = await db.query(
        `SELECT r.*, p.title AS parking_title,p.address,p.photos,p.admin_deactivated_at,
                reporter.name AS reporter_name, reviewer.name AS reviewer_name
         FROM parking_reports r JOIN parking_spaces p ON p.id = r.parking_space_id
         JOIN users reporter ON reporter.id = r.reporter_id LEFT JOIN users reviewer ON reviewer.id = r.reviewed_by
         ORDER BY (r.status = 'OPEN') DESC,r.created_at DESC`
    );
    res.json({ reports: rows });
});

const reviewListingReport = bookingHandler(async (req, res) => {
    const id = idParam(req);
    const { status, note = "" } = req.body;
    if (!["RESOLVED","DISMISSED"].includes(status) || typeof note !== "string" || note.trim().length > 1000) {
        throw bookingError(400, "Choose a review outcome and a note of up to 1,000 characters.");
    }
    await transaction(async client => {
        const { rows: [report] } = await client.query(
            `UPDATE parking_reports SET status = $2,review_note = $3,reviewed_by = $4,reviewed_at = NOW()
             WHERE id = $1 AND status = 'OPEN' RETURNING parking_space_id`, [id,status,note.trim(),req.user.userId]
        );
        if (!report) throw bookingError(409, "This report is missing or has already been reviewed.");
        await audit(client, req.user.userId, "LISTING_REPORT_REVIEWED", null, { reportId: id, status });
    });
    res.json({ message: "Listing report reviewed." });
});

const reportListing = bookingHandler(async (req, res) => {
    const id = idParam(req);
    const reason = typeof req.body.reason === "string" ? req.body.reason.trim() : "";
    if (reason.length < 10 || reason.length > 1000) throw bookingError(400, "Describe the issue in 10–1,000 characters.");
    const userId = req.user.userId;
    const { rows: [report] } = await db.query(
        `INSERT INTO parking_reports(parking_space_id,reporter_id,reason)
         SELECT p.id,$2,$3 FROM parking_spaces p WHERE p.id = $1 AND p.owner_id <> $2
           AND p.archived_at IS NULL AND p.approval_status = 'APPROVED' AND p.is_available AND p.admin_deactivated_at IS NULL
         ON CONFLICT (parking_space_id,reporter_id) WHERE status = 'OPEN' DO NOTHING RETURNING id`, [id,userId,reason]
    );
    if (!report) throw bookingError(409, "This listing cannot be reported or you already have an open report.");
    res.status(201).json({ message: "Report sent for admin review.", id: report.id });
});

function moderateListing(approval) {
    return bookingHandler(async (req, res) => {
        const id = idParam(req);
        const reason = approval === "REJECTED" && typeof req.body.reason === "string" ? req.body.reason.trim() : "";
        if (approval === "REJECTED" && (!reason || reason.length > 1000)) {
            throw bookingError(400, "Enter a rejection reason of 1–1,000 characters.");
        }
        const parking = await transaction(async client => {
            const { rows: [listing] } = await client.query(
                `SELECT id,title,owner_id,approval_status FROM parking_spaces WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [id]
            );
            if (!listing) throw bookingError(404, "Listing not found.");
            if (listing.approval_status !== "PENDING") throw bookingError(409, "Only pending listings can be approved or rejected.");
            const { rows: [updated] } = await client.query(
                `UPDATE parking_spaces SET approval_status = $2,rejection_reason = $3
                 WHERE id = $1 RETURNING id,title,approval_status,rejection_reason`, [id, approval, reason || null]
            );
            await audit(client, req.user.userId, "LISTING_" + approval, listing.owner_id, { parkingId: id, reason: reason || null });
            await createNotification(listing.owner_id, "LISTING_MODERATION", approval === "APPROVED" ? "Listing approved" : "Listing rejected",
                approval === "APPROVED" ? `ParkShare approved ${listing.title}.` : `${listing.title}: ${reason}`, { client });
            return updated;
        });
        res.json({ parking, message: approval === "APPROVED" ? "Parking listing approved." : "Parking listing rejected." });
    });
}

module.exports = { approveParking: moderateListing("APPROVED"), rejectParking: moderateListing("REJECTED"), userDetails, setAccountStatus, setListingStatus, bookingDetails, monitorPayments,
    getListingReports, reviewListingReport, reportListing };
