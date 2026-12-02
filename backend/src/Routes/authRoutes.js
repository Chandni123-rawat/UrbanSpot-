
const express = require("express");
const authenticate = require("../middleware/authMiddleware");
const {
    register,
    login,
    refreshAccessToken,
    logout,
    changePassword
} = require("../controllers/authController");

const router = express.Router();

router.post("/register", register);
router.post("/refresh", refreshAccessToken);
router.post("/login", login);
router.post("/logout", logout);
router.post("/change-password", authenticate, changePassword);
module.exports = router;
