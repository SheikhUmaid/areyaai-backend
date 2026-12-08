import User from "../models/user.model.js";
import jwt from "jsonwebtoken";
import { setAuthCookie, clearAuthCookie } from "../utils/authCookie.js";
import { FRONTEND_URL } from "../utils/frontendUrl.js";
import { sendEmail } from "../services/email.service.js";


const registerUser = async (req, res) => {
    try {
        const { fullName, email, password } = req.body;


        if (!fullName || !email || !password) {
            return res.status(400).json({ message: "All fields are required" });
        }

        // Check if the user already exists
        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res
                .status(400)
                .json({ message: "User already exists" });
        }

        // Create a new user
        const newUser = User({ fullName, email, password });
        await newUser.save();
        newUser.password = undefined; // Hide the password in the response

        return res.status(201).json({ message: "User registered successfully", user: newUser });
    } catch (error) {
        return res.status(500).json({ message: "Server error", error: error.message });
    }
};



const loginUser = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                message: "email and password is required",
            })
        }

        // Check if the user exists
        const user = await User.findOne({ email }).select("+password");
        if (!user) {
            return res.status(400).json({ message: "Invalid email or password" });
        }

        // Accounts created with Google/Facebook have no password; bcrypt would throw on them
        if (!user.password) {
            return res.status(400).json({ message: "This account was created with Google or Facebook. Please sign in with that button." });
        }

        // Check if the password is correct
        const isMatch = await user.comparePassword(password);
        if (!isMatch) {
            return res.status(400).json({ message: "Invalid email or password" });
        }

        // Generate a JWT token
        const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
            expiresIn: "100d",
        });
        setAuthCookie(res, token);
        user.accessToken = token;

        await user.save();

        user.password = undefined; // Hide the password in the response
        return res.status(200).json({ accessToken: token, user });
    } catch (error) {
        return res.status(500).json({ message: "Server error", error: error.message });
    }
};



const profile = async (req, res) => {
    try {
        const id = req.user._id;

        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        return res.status(200).json({ user });
    } catch (error) {
        return res.status(500).json({ message: "Server error", error: error.message });
    }
};

const updateProfile = async (req, res) => {
    try {
        const id = req.user._id;
        const { fullName, email, password } = req.body;

        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" })
        }
        if (user._id.toString() !== id.toString()) {
            return res.status(403).json({ success: false, message: "You are not authorized to update this profile" })
        }

        if (fullName) user.fullName = fullName;
        if (email) user.email = email;
        if (password) user.password = password;

        await user.save();
        user.password = undefined; // Hide the password in the response

        return res.status(200).json({ success: true, message: "Profile updated successfully", user })
    } catch (error) {
        return res.status(500).json({ success: false, message: "Server error", error: error.message })
    }
}

const deleteProfile = async (req, res) => {
    try {
        const id = req.user._id;

        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" })
        }
        if (user._id.toString() !== id.toString()) {
            return res.status(403).json({ success: false, message: "You are not authorized to delete this profile" })
        }

        await User.findByIdAndDelete(id);

        return res.status(200).json({ success: true, message: "Profile deleted successfully" })
    } catch (error) {
        return res.status(500).json({ success: false, message: "Server error", error: error.message })
    }
}


const logoutProfile = async (req, res) => {
    try {
        const id = req.user._id;

        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" })
        }
        if (user._id.toString() !== id.toString()) {
            return res.status(403).json({ success: false, message: "You are not authorized to update this profile" })
        }
        clearAuthCookie(res);
        user.accessToken = null;
        await user.save()

        return res.status(200).json({ "message": "Logged out succesfully" })
    } catch (error) {
        return res.status(500).json({ "message": "internal server error" })
    }

}


// Reset tokens are signed with a per-user secret that includes the current password
// hash, so a link stops working as soon as the password changes (single use).
const resetSecretFor = (user) => `${process.env.JWT_SECRET}:reset:${user.password || ""}`;

const RESET_LINK_SENT = "If an account exists for that email, we've sent a password reset link.";
const RESET_COOLDOWN_MS = 60 * 1000;
const lastResetRequest = new Map(); // email -> timestamp, limits email spam

const generateResetPasswordLink = async (req, res) => {
    try {
        const email = typeof req.body.email === "string" ? req.body.email.trim() : "";
        if (!email) {
            return res.status(400).json({ success: false, message: "Email is required" });
        }

        // Same answer whether or not the account exists, so this can't be used to
        // find out who is registered. The link itself only ever goes by email.
        res.status(200).json({ success: true, message: RESET_LINK_SENT });

        const now = Date.now();
        if (now - (lastResetRequest.get(email) || 0) < RESET_COOLDOWN_MS) return;
        lastResetRequest.set(email, now);

        const user = await User.findOne({ email }).select("+password");
        if (!user) return;

        const resetToken = jwt.sign({ id: user._id, purpose: "password-reset" }, resetSecretFor(user), { expiresIn: "15m" });
        const resetUrl = `${FRONTEND_URL}/reset-password?id=${user._id}&token=${resetToken}`;

        await sendEmail({
            to: user.email,
            subject: "Reset your password",
            text: `Hi ${user.fullName},\n\nUse this link to reset your password (valid for 15 minutes):\n${resetUrl}\n\nIf you didn't ask for this, you can ignore this email.`,
            html: `<p>Hi ${escapeHtml(user.fullName)},</p>
<p>Use the link below to reset your password. It is valid for 15 minutes.</p>
<p><a href="${resetUrl}">Reset my password</a></p>
<p>If you didn't ask for this, you can ignore this email.</p>`,
        });
    } catch (error) {
        console.error("[PasswordReset] could not send reset email:", error.message);
        if (!res.headersSent) res.status(500).json({ success: false, message: "Server error" });
    }
};

const escapeHtml = (value = "") =>
    String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);


const resetPassword = async (req, res) => {
    const invalidLink = () => res.status(400).json({ success: false, message: "Invalid or expired password reset link" });
    try {
        // id and token come from the link's query string (?id=...&token=...)
        const { id, token } = req.query;
        const { newPassword } = req.body;

        if (!id || !token || !newPassword) {
            return res.status(400).json({ success: false, message: "All fields are required" });
        }
        if (typeof newPassword !== "string" || newPassword.length < 8) {
            return res.status(400).json({ success: false, message: "Password must be at least 8 characters" });
        }

        const user = await User.findById(id).select("+password").catch(() => null);
        if (!user) return invalidLink();

        try {
            const payload = jwt.verify(token, resetSecretFor(user));
            if (payload.purpose !== "password-reset" || String(payload.id) !== String(user._id)) return invalidLink();
        } catch {
            return invalidLink(); // expired, tampered with, or already used
        }

        user.password = newPassword; // hashed by the model's pre-save hook
        user.accessToken = null;     // log out everywhere: old login tokens stop working
        await user.save();

        return res.status(200).json({ success: true, message: "Password reset successfully! Please log in with your new password." });
    } catch (error) {
        console.error("[PasswordReset] reset failed:", error);
        return res.status(500).json({ success: false, message: "Server error" });
    }
};



export { registerUser, loginUser, profile, updateProfile, deleteProfile, logoutProfile, generateResetPasswordLink, resetPassword };
