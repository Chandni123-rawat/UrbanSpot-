const express = require("express");
const { getMe, updateMe} = require("../controllers/userController");
const { changePassword } = require("../controllers/authController");
const authenticate = require("../middleware/authMiddleware");
const router = express.Router();
router.patch("/change-password", authenticate, changePassword);
router.get("/me", authenticate, getMe);

router.patch("/me", authenticate, updateMe);
module.exports = router;