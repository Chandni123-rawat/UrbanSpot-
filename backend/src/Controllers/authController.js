const bcrypt = require("bcrypt");
const db = require("../config/db");
const jwt = require("jsonwebtoken");
const { signAccess, signRefresh } = require("../services/authSession");
const { emailAddress, validEmail, validName, validPhone, validPassword } = require("../services/accountValidation");

const login = async (req, res) => {
    try {
        const { password } = req.body;
        const email = emailAddress(req.body.email);

        if (!validEmail(email) || typeof password !== "string" || !password) {
            return res.status(400).json({
                message: "Email and password are required"
            });
        }
       

        const result = await db.query(
            "SELECT * FROM users WHERE lower(email) = $1",
            [email]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({
                message: "Invalid email or password"
            });
        }

        const user = result.rows[0];


        const passwordMatch = await bcrypt.compare(
            password,
            user.password_hash
        );

        if (!passwordMatch) {
            return res.status(401).json({
                message: "Invalid email or password"
            });
        }

        if (user.account_status === "DEACTIVATED") return res.status(403).json({ message: "This account is deactivated." });
        if (user.verification_status !== "verified") {
            return res.status(403).json({ message: "Verify your mobile number before signing in." });
        }

        const refreshToken = signRefresh(user);
        const accessToken = signAccess(user, refreshToken);
        const session = await db.query(
            "UPDATE users SET refresh_token = $1 WHERE id = $2 AND password_hash = $3 AND account_status <> 'DEACTIVATED'",
            [refreshToken, user.id, user.password_hash]
        );
        if (!session.rowCount) {
            return res.status(401).json({ message: "Credentials changed. Please try again." });
        }

        res.status(200).json({
            message: "Login successful",
            accessToken,
            refreshToken,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        });

    } catch (error) {
        console.error("Login error:", error);

        res.status(500).json({
            message: "Internal server error"
        });
    }
};


const refreshAccessToken = async (req, res) => {
    try {
        const { refreshToken } = req.body;

        if (typeof refreshToken !== "string" || !refreshToken) {
            return res.status(400).json({
                message: "Refresh token is required"
            });
        }

        const decoded = jwt.verify(
            refreshToken,
            process.env.JWT_SECRET,
            { algorithms: ["HS256"] }
        );

        if (decoded.type !== "refresh" || !Number.isInteger(decoded.userId)) {
            return res.status(401).json({ message: "Invalid refresh token" });
        }

        const result = await db.query(
            `SELECT id, role
             FROM users
             WHERE id = $1
               AND refresh_token = $2 AND verification_status = 'verified' AND account_status <> 'DEACTIVATED'`,
            [decoded.userId, refreshToken]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({
                message: "Invalid refresh token"
            });
        }

        const user = result.rows[0];

        const newAccessToken = signAccess(user, refreshToken);

        res.status(200).json({
            message: "Access token refreshed successfully",
            accessToken: newAccessToken
        });

    } catch (error) {
        console.error("Refresh token error:", error);

        return res.status(401).json({
            message: "Invalid or expired refresh token"
        });
    }
};




async function register(req, res, next) {
    const { name, phone, password, role } = req.body;
    const email = emailAddress(req.body.email);
    if (!validName(name) || !validPhone(phone) || !validEmail(email) || !validPassword(password) || !["owner","seeker"].includes(role)) {
        return res.status(400).json({ message: "Enter a valid name, email, phone, account type and password." });
    }
    try {
        const result = await db.query(
            "INSERT INTO users(name,email,phone,password_hash,role,verification_status) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id",
            [name.trim(),email,phone.trim(),await bcrypt.hash(password,10),role,"verified"]
        );
        if (!result.rowCount) return res.status(409).json({ message: "Email or phone already registered." });
        return res.status(201).json({ message: "Account created. You can sign in." });
    } catch (error) { return next(error); }
}

const logout = async (req, res) => {
    try {
        const { refreshToken } = req.body;

        if (typeof refreshToken !== "string" || !refreshToken) {
            return res.status(400).json({
                message: "Refresh token is required"
            });
        }

        await db.query(
            `UPDATE users
             SET refresh_token = NULL
             WHERE refresh_token = $1
             RETURNING id`,
            [refreshToken]
        );


        res.status(200).json({
            message: "Logout successful"
        });

    } catch (error) {
        console.error("Logout error:", error);

        res.status(500).json({
            message: "Internal server error"
        });
    }
};




const changePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword, confirmPassword } = req.body;

        if (typeof currentPassword !== "string" || !currentPassword || !newPassword ||
            (confirmPassword === undefined && req.method !== "PATCH")) {
            return res.status(400).json({
                message: "All password fields are required"
            });
        }

        if (!validPassword(newPassword)) {
            return res.status(400).json({
                message: "New password must be at least 8 characters and at most 72 bytes"
            });
        }

        if (confirmPassword !== undefined && newPassword !== confirmPassword) {
            return res.status(400).json({
                message: "New password and confirm password do not match"
            });
        }

        if (currentPassword === newPassword) {
            return res.status(400).json({
                message: "New password must be different from current password"
            });
        }

        const userId = req.user.userId;
        const result = await db.query(
            `SELECT password_hash
             FROM users
             WHERE id = $1`,
            [userId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "User not found"
            });
        }

        const isMatch = await bcrypt.compare(
            currentPassword,
            result.rows[0].password_hash
        );

        if (!isMatch) {
            return res.status(400).json({
                message: "Current password is incorrect"
            });
        }

        const newPasswordHash = await bcrypt.hash(newPassword, 10);

        const changed = await db.query(
            `UPDATE users SET password_hash = $1, refresh_token = NULL
             WHERE id = $2 AND password_hash = $3`,
            [newPasswordHash, userId, result.rows[0].password_hash]
        );
        if (!changed.rowCount) {
            return res.status(409).json({ message: "Password changed in another request. Sign in again." });
        }

        return res.status(200).json({
            message: "Password changed successfully. Please login again."
        });

    } catch (error) {
        console.error("Change password error:", error);

        return res.status(500).json({
            message: "Internal server error"
        });
    }
};



module.exports = {
    register,
    login,
    refreshAccessToken,
    logout,
    changePassword
};