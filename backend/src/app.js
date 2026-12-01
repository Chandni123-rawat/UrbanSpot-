require("dotenv").config();
const express = require("express");
const cors = require("cors");
const db = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const parkingRoutes = require("./routes/parkingRoutes");
const bookingRoutes = require("./routes/bookingRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const vehicleRoutes = require("./routes/vehicleRoutes");
const userRoutes = require("./routes/userRoutes");
const app = express();
const notificationRoutes = require("./routes/notificationRoutes");
const ownerRoutes = require("./routes/ownerRoutes");
const adminRoutes = require("./routes/adminRoutes");




app.use(cors());
app.use(express.json({
    verify: (req, res, buf) => {
        if (req.path === "/api/payments/webhook") {
            req.rawBody = buf;
        }
    }
}));
app.use((req, res, next) => {
    req.body ??= {};
    next();
});
app.use("/api/payments", paymentRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/parking", parkingRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/vehicles", vehicleRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/owner", ownerRoutes);
app.use("/api/admin", adminRoutes);




app.get("/", (req, res) => {
    res.json({
        message: "ParkShare API is running"
    });
});

app.get("/test-db", async (req, res) => {
    try {
        const result = await db.query("SELECT NOW()");

        res.json({
            message: "Database connected successfully",
            time: result.rows[0].now
        });
    } catch (error) {
        console.error("Database connection error:", error);

        res.status(500).json({
            message: "Database connection failed"
        });
    }
});


app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.code === "LIMIT_FILE_SIZE") return res.status(413).json({ message: "Each image must be 5 MB or smaller." });
    if (error.name === "MulterError" || error.message === "Only image files are allowed") {
        return res.status(400).json({ message: "Upload up to five image files." });
    }
    if (error.type === "entity.parse.failed") {
        return res.status(400).json({ message: "Send a valid JSON request body." });
    }
    console.error(error);
    return res.status(500).json({ message: "Internal server error" });
});

module.exports = app;