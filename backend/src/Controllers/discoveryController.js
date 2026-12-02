const db = require("../config/db");
const { positiveId, validWindow, validDate } = require("../services/parkingValidation");

function numberParam(value, min, max, fallback) {
    if (value === undefined || value === "") return fallback;
    if (typeof value !== "string" || !value.trim()) return NaN;
    const number = Number(value);
    return Number.isFinite(number) && number >= min && number <= max ? number : NaN;
}

// Keep the same window semantics and peak-load calculation used at booking time.
const availability = `CASE WHEN p.is_available AND EXISTS (
    SELECT 1 FROM availability_slots s
    WHERE s.parking_space_id = p.id AND s.date = $1 AND s.status = 'open'
      AND s.start_time <= $2 AND s.end_time >= $3
) AND NOT EXISTS (
    SELECT 1 FROM availability_slots s
    WHERE s.parking_space_id = p.id AND s.date = $1 AND s.status = 'blocked'
      AND s.start_time < $3 AND s.end_time > $2
) THEN GREATEST(p.capacity - parking_peak_load(p.id, $1, $2, $3), 0) ELSE 0 END`;

async function searchParking(req, res) {
    const { date, startTime, endTime, vehicleType, availableOnly = "true", sort = "nearest" } = req.query;
    const lat = numberParam(req.query.latitude, -90, 90, NaN);
    const lng = numberParam(req.query.longitude, -180, 180, NaN);
    const radius = numberParam(req.query.radius, 0.1, 100, 5);
    const min = numberParam(req.query.minPrice, 0, 999999.99, 0);
    const max = numberParam(req.query.maxPrice, 0, 999999.99, 999999.99);
    const rawIds = req.query.ids;
    const ids = typeof rawIds === "string" ? [...new Set(rawIds.split(","))] : null;

    if (![lat, lng, radius, min, max].every(Number.isFinite) || min > max ||
        !validWindow(date, startTime, endTime) || vehicleType !== undefined && !["car", "bike"].includes(vehicleType) ||
        !["true", "false"].includes(availableOnly) || !["nearest", "cheapest"].includes(sort) ||
        rawIds !== undefined && (!ids || ids.length > 3 || !ids.every(positiveId))) {
        return res.status(400).json({ message: "Enter a valid destination, date, time range, vehicle type, price range and distance." });
    }

    const { rows } = await db.query(
        `WITH nearby AS MATERIALIZED (
            SELECT p.*, u.name AS owner_name,
                6371 * acos(LEAST(1, GREATEST(-1,
                    sin(radians($4)) * sin(radians(p.latitude)) +
                    cos(radians($4)) * cos(radians(p.latitude)) * cos(radians(p.longitude) - radians($5))
                ))) AS distance_km
            FROM parking_spaces p JOIN users u ON u.id = p.owner_id
            WHERE p.archived_at IS NULL AND p.approval_status = 'APPROVED' AND p.is_available
              AND p.admin_deactivated_at IS NULL AND u.account_status = 'ACTIVE'
              AND p.latitude IS NOT NULL AND p.longitude IS NOT NULL
              AND p.price_per_hour BETWEEN $7 AND $8
              AND ($9::text IS NULL OR $9 = ANY(p.vehicle_types))
              AND ($10::int[] IS NULL OR p.id = ANY($10))
         ), matches AS MATERIALIZED (
            SELECT p.id, p.owner_id, p.owner_name, p.title, p.description, p.address, p.latitude, p.longitude,
                   p.price_per_hour, p.capacity, p.vehicle_types, p.photos, p.is_available, p.distance_km,
                   ${availability} AS available_slots
            FROM nearby p WHERE p.distance_km <= $6
         )
         SELECT * FROM matches WHERE (NOT $11::boolean OR available_slots > 0)
         ORDER BY CASE WHEN $12 = 'cheapest' THEN price_per_hour END, distance_km, id
         LIMIT 100`,
        [date, startTime, endTime, lat, lng, radius, min, max, vehicleType ?? null, ids, availableOnly === "true", sort]
    );
    return res.json({ parkings: rows });
}

async function getParkingSchedule(req, res) {
    const { date, startTime, endTime } = req.query;
    if (!positiveId(req.params.id) || date !== undefined && !validDate(date) ||
        (startTime !== undefined || endTime !== undefined) && !validWindow(date, startTime, endTime)) {
        return res.status(400).json({ message: "Enter a valid parking ID, date and time range." });
    }
    const id = Number(req.params.id);
    const { rows: [listing] } = await db.query(
        `SELECT p.id FROM parking_spaces p JOIN users u ON u.id = p.owner_id
         WHERE p.id = $1 AND p.archived_at IS NULL AND p.approval_status = 'APPROVED'
           AND p.admin_deactivated_at IS NULL AND u.account_status = 'ACTIVE'`, [id]
    );
    if (!listing) return res.status(404).json({ message: "Parking space not found." });

    const { rows: [schedule] } = await db.query(
        `WITH listing AS (
            SELECT p.id, p.capacity, p.is_available FROM parking_spaces p JOIN users u ON u.id = p.owner_id
            WHERE p.id = $4 AND p.archived_at IS NULL AND p.approval_status = 'APPROVED'
              AND p.admin_deactivated_at IS NULL AND u.account_status = 'ACTIVE'
        ), slots AS (
            SELECT s.date, s.start_time, s.end_time, s.status FROM availability_slots s
            JOIN listing p ON p.id = s.parking_space_id AND p.is_available
            WHERE s.date BETWEEN GREATEST(COALESCE($1::date, CURRENT_DATE), CURRENT_DATE)
                            AND GREATEST(COALESCE($1::date, CURRENT_DATE), CURRENT_DATE) + 13
        ), reservations AS (
            SELECT b.date, b.start_time, b.end_time FROM bookings b
            WHERE b.parking_space_id = $4 AND b.status IN ('PENDING_PAYMENT','CONFIRMED','ACTIVE','CANCELLATION_PENDING')
              AND b.date IN (SELECT date FROM slots)
        ), boundaries AS (
            SELECT date, start_time AS point FROM slots UNION SELECT date, end_time FROM slots
            UNION SELECT date, start_time FROM reservations UNION SELECT date, end_time FROM reservations
        ), segments AS (
            SELECT date, point AS start_time, LEAD(point) OVER (PARTITION BY date ORDER BY point) AS end_time
            FROM boundaries
        ), availability_segments AS (
            SELECT i.date, i.start_time, i.end_time, p.capacity - parking_peak_load(p.id, i.date, i.start_time, i.end_time) AS available_slots
            FROM segments i CROSS JOIN listing p
            WHERE i.end_time IS NOT NULL
              AND EXISTS (SELECT 1 FROM slots s WHERE s.date = i.date AND s.status = 'open'
                          AND s.start_time <= i.start_time AND s.end_time >= i.end_time)
              AND NOT EXISTS (SELECT 1 FROM slots s WHERE s.date = i.date AND s.status = 'blocked'
                              AND s.start_time < i.end_time AND s.end_time > i.start_time)
        )
        SELECT COALESCE((SELECT json_agg(a ORDER BY a.date, a.start_time) FROM availability_segments a WHERE a.available_slots > 0), '[]') AS slots,
            CASE WHEN $2::time IS NOT NULL THEN (SELECT ${availability} FROM listing p) END AS available_slots`,
        [date ?? null, startTime ?? null, endTime ?? null, id]
    );
    return res.json(schedule);
}

module.exports = { searchParking, getParkingSchedule };
