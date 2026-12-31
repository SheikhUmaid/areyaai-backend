import { Router } from "express";
import { requestCode, registerUser, loginUser, profile, updateProfile, deleteProfile, logoutProfile, generateResetPasswordLink, resetPassword } from "../controllers/user.controller.js";
import authMiddleware from "../middlewares/auth.middleware.js";

const router = Router();

router.post("/verification-code", requestCode);
router.post("/register", registerUser);
router.post("/login", loginUser);
router.post("/generateResetLink",generateResetPasswordLink) //email body
router.post("/resetPassword", resetPassword)// id and token queryparam


router.use(authMiddleware); // Apply auth middleware to all routes below

router.get("/profile", profile);
router.put("/profile", updateProfile);
router.delete("/profile", deleteProfile);
router.post("/logout", logoutProfile);

export default router;