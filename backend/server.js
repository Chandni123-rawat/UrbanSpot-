
require("dotenv").config({ path: require("node:path").join(__dirname, ".env") });

const app = require("./src/app");
const {
    autoCheckoutExpiredSessions
} = require("./src/controllers/bookingController");

const expirePendingBookings = require("./src/services/bookingExpiryService");
const { reconcileRefunds } = require("./src/services/refundService");

const sendBookingReminders = require("./src/services/bookingReminderService");

const PORT = process.env.PORT || 15053;

// Prevent overlapping executions of the same job.
let autoCheckoutRunning = false;

const runAutoCheckout = async () => {
    if (autoCheckoutRunning) {
        return;
    }

    autoCheckoutRunning = true;

    try {
        await autoCheckoutExpiredSessions();
    } catch (error) {
        console.error(
            "Scheduled auto-checkout failed:",
            error.message
        );
    } finally {
        autoCheckoutRunning = false;
    }
};

app.listen(PORT, process.env.HOST || '127.0.0.1', () => {
    console.log(`Server running on port ${PORT}`);

    // Run once at startup.
    runAutoCheckout();
    expirePendingBookings();
    reconcileRefunds();
    sendBookingReminders();

    // Then check every minute.
    setInterval(runAutoCheckout, 60 * 1000);
    setInterval(expirePendingBookings, 30 * 1000);
    setInterval(reconcileRefunds, 60 * 1000);
    setInterval(sendBookingReminders, 60 * 1000);

    console.log("Automatic checkout scheduler started.");
});
