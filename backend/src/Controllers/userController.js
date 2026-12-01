const db = require("../config/db");
const { validName, validPhone } = require("../services/accountValidation");


const getMe = async (req, res) => {
    try {
        const userId = req.user.userId;

        const result = await db.query(
            `SELECT 
                id,
                name,
                email,
                phone,
                role,
                verification_status,
                created_at,
                account_status,
                bio
             FROM users
             WHERE id = $1`,
            [userId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "User not found"
            });
        }

        res.json({ user: result.rows[0] });

    } catch (error) {
        console.error("Get profile error:", error);

        res.status(500).json({
            message: "Internal server error"
        });
    }
};

const updateMe = async (req, res) => {
    try {
        const userId = req.user.userId;
        const { name, phone, bio } = req.body;
        if (Object.keys(req.body).some((key) => !["name", "phone", "bio"].includes(key))) {
            return res.status(400).json({ message: "Only name, phone and bio can be edited here." });
        }
        if (name === undefined && phone === undefined && bio === undefined ||
            name !== undefined && !validName(name) ||
            phone !== undefined && !validPhone(phone) ||
            bio !== undefined && (typeof bio !== "string" || bio.trim().length > 500)) {
            return res.status(400).json({ message: "Enter a valid name, phone number (7–15 digits), or bio (up to 500 characters)." });
        }

        const result = await db.query(
            `UPDATE users
             SET
                name = COALESCE($1, name),
                phone = COALESCE($2, phone),
                bio = COALESCE($3, bio)
             WHERE id = $4
             RETURNING
                id,
                name,
                email,
                phone,
                role,
                verification_status,
                created_at,
                account_status,
                bio`,
            [name?.trim() ?? null, phone?.trim() ?? null, bio?.trim() ?? null, userId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "User not found"
            });
        }

        res.status(200).json({
            message: "Profile updated successfully",
            user: result.rows[0]
        });

    } catch (error) {
        if (error.code === "23505") {
            return res.status(409).json({ message: "That phone number is already registered." });
        }
        console.error("Update profile error:", error);

        res.status(500).json({
            message: "Internal server error"
        });
    }
};

module.exports = { getMe, updateMe };
