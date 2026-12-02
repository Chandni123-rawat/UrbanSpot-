const db = require("../config/db");

async function createNotification(userId, type, title, message, options = {}) {
    const { client = db, bookingId = null, eventKey = null } = options;
    const { rows: [notification] } = await client.query(
        `INSERT INTO notifications (user_id,type,title,message,booking_id,event_key)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (user_id,event_key) DO NOTHING RETURNING *`,
        [userId, type, title, message, bookingId, eventKey]
    );
    return notification;
}

function notifyBooking(client, bookingId, event, recipients) {
    return Promise.all(recipients.map(([userId, type, title, message]) =>
        createNotification(userId, type, title, message, { client, bookingId, eventKey: `booking:${bookingId}:${event}` })
    ));
}

module.exports = { createNotification, notifyBooking };
