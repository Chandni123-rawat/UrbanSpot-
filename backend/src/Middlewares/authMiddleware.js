const jwt = require("jsonwebtoken");
const db = require("../config/db");
const { sessionId } = require("../services/authSession");

const authenticate = async (req, res, next) => {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return res.status(401).json({ message: "Access token required" });

    let claims;
    try {
        claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    } catch {
        return res.status(401).json({ message: "Invalid or expired access token" });
    }
    if (claims.type !== "access" || !Number.isInteger(claims.userId)) {
        return res.status(401).json({ message: "Invalid access token" });
    }

    try {
        const { rows: [user] } = await db.query(
            "SELECT role, verification_status, refresh_token, account_status FROM users WHERE id = $1",
            [claims.userId]
        );
        if (user?.account_status === "DEACTIVATED") return res.status(401).json({ message: "This account is deactivated." });
        if (!user?.refresh_token || sessionId(user.refresh_token) !== claims.sid ||
            user.verification_status !== "verified") {
            return res.status(401).json({ message: "Session has ended. Please sign in again." });
        }
        req.user = { userId: claims.userId, role: user.role };
        return next();
    } catch (error) {
        return next(error);
    }
};

module.exports = authenticate;
