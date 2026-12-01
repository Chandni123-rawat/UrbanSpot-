const db = require("../config/db");

const createVehicle = async (req, res) => {
    try {
        const userId = req.user.userId;

        const {
            vehicle_number,
            vehicle_type
        } = req.body;

        if (!vehicle_number || !vehicle_type) {
            return res.status(400).json({
                message: "Vehicle number and vehicle type are required"
            });
        }

        const result = await db.query(
            `INSERT INTO vehicles
            (
                user_id,
                vehicle_number,
                vehicle_type
            )
            VALUES ($1, $2, $3)
            RETURNING *`,
            [
                userId,
                vehicle_number,
                vehicle_type
            ]
        );

        res.status(201).json({
            message: "Vehicle added successfully",
            vehicle: result.rows[0]
        });

    } catch (error) {
        console.error("Create vehicle error:", error);

        res.status(500).json({
            message: "Internal server error"
        });
    }
};


const getMyVehicles = async (req, res) => {
    try {
        const userId = req.user.userId;

        const result = await db.query(
            `SELECT
                id,
                vehicle_number,
                vehicle_type,
                created_at
             FROM vehicles
             WHERE user_id = $1
             ORDER BY created_at DESC`,
            [userId]
        );

        res.status(200).json({
            vehicles: result.rows
        });

    } catch (error) {
        console.error("Get vehicles error:", error);

        res.status(500).json({
            message: "Internal server error"
        });
    }
};

const updateVehicle = async (req, res) => {
    try {
        const vehicleId = req.params.id;
        const userId = req.user.userId;

        const {
            vehicle_number,
            vehicle_type
        } = req.body;

        if (!vehicle_number && !vehicle_type) {
            return res.status(400).json({
                message: "At least one field is required"
            });
        }

        const result = await db.query(
            `UPDATE vehicles
             SET
                vehicle_number = COALESCE($1, vehicle_number),
                vehicle_type = COALESCE($2, vehicle_type)
             WHERE id = $3
               AND user_id = $4
             RETURNING *`,
            [
                vehicle_number || null,
                vehicle_type || null,
                vehicleId,
                userId
            ]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "Vehicle not found"
            });
        }

        res.status(200).json({
            message: "Vehicle updated successfully",
            vehicle: result.rows[0]
        });

    } catch (error) {
        console.error("Update vehicle error:", error);

        res.status(500).json({
            message: "Internal server error"
        });
    }
};

const deleteVehicle = async (req, res) => {
    try {
        const vehicleId = req.params.id;
        const userId = req.user.userId;

        const result = await db.query(
            `DELETE FROM vehicles
             WHERE id = $1
               AND user_id = $2
             RETURNING id`,
            [vehicleId, userId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "Vehicle not found"
            });
        }

        res.status(200).json({
            message: "Vehicle deleted successfully"
        });

    } catch (error) {
        console.error("Delete vehicle error:", error);

        res.status(500).json({
            message: "Internal server error"
        });
    }
};
module.exports = {
    createVehicle,
    getMyVehicles,
    updateVehicle,
    deleteVehicle
};