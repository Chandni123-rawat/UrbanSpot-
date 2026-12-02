const express = require("express");

const {
    createVehicle,
    getMyVehicles,
    updateVehicle,
    deleteVehicle
} = require("../controllers/vehicleController");

const authenticate = require("../middleware/authMiddleware");

const router = express.Router();

router.post(
    "/",
    authenticate,
    createVehicle
);

router.get(
    "/my",
    authenticate,
    getMyVehicles
);

router.patch(
    "/:id",
    authenticate,
    updateVehicle
);

router.delete(
    "/:id",
    authenticate,
    deleteVehicle
);

module.exports = router;