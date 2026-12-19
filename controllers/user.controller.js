import bcrypt from "bcrypt";
import User from "../models/user.model.js";
import jwt from "jsonwebtoken";
import { setAuthCookie, clearAuthCookie } from "../utils/authCookie.js";
import { FRONTEND_URL } from "../utils/frontendUrl.js";
import { sendEmail } from "../services/email.service.js";

function normalizeEmail(value) {
    if (typeof value !== "string" || value.length > 254) return "";
    const email = value.trim().toLowerCase();
    return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) ? email : "";
}

const validPassword = value => typeof value === "string" && value.length >= 8 && Buffer.byteLength(value) <= 72;
const validName = value => typeof value === "string" && value.trim().length > 0 && value.length <= 150;

async function registerUser(req, res) {
    const { fullName, password } = req.body ?? {};
    const email = normalizeEmail(req.body?.email);
    if (!validName(fullName) || !email)
        return res.status(400).json({ message: "A name and valid email are required" });
    if (!validPassword(password))
        return res.status(400).json({ message: "Password must be at least 8 characters and at most 72 bytes" });
    if (await User.byEmail(email)) return res.status(409).json({ message: "User already exists" });
    const user = await User.create({ fullName: fullName.trim(), email, password });
    res.status(201).json({ message: "User registered successfully", user });
}

async function loginUser(req, res) {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    const user = email && await User.byEmail(email).select("+password");
    if (!user?.password || typeof password !== "string" || !await user.comparePassword(password)) {
        return res.status(400).json({ message: "Invalid email or password" });
    }
    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "100d" });
    const result = await User.updateOne({ _id: user._id, password: user.password }, { accessToken: token });
    if (!result.matchedCount) return res.status(401).json({ message: "Please sign in again" });
    setAuthCookie(res, token);
    res.json({ accessToken: token, user });
}

function profile(req, res) {
    res.json({ user: req.user });
}

async function updateProfile(req, res) {
    const { fullName, email, password } = req.body ?? {};
    const user = req.user;
    if (fullName !== undefined) {
        if (!validName(fullName)) return res.status(400).json({ message: "Invalid name" });
        user.fullName = fullName.trim();
    }
    if (email !== undefined) {
        const address = normalizeEmail(email);
        if (!address) return res.status(400).json({ message: "Invalid email" });
        const existing = await User.byEmail(address);
        if (existing && !existing._id.equals(user._id))
            return res.status(409).json({ message: "Email already in use" });
        user.email = address;
    }
    if (password !== undefined && password !== "") {
        if (!validPassword(password))
            return res.status(400).json({ message: "Password must be at least 8 characters and at most 72 bytes" });
        user.password = password;
    }
    await user.save();
    res.json({ success: true, message: "Profile updated successfully", user });
}

async function deleteProfile(req, res) {
    await User.deleteOne({ _id: req.user._id });
    clearAuthCookie(res);
    res.json({ success: true, message: "Profile deleted successfully" });
}

async function logoutProfile(req, res) {
    await User.updateOne({ _id: req.user._id, accessToken: req.authToken }, { accessToken: null });
    clearAuthCookie(res);
    res.json({ message: "Logged out successfully" });
}

// Reset tokens are signed with a per-user secret that includes the current password
// hash, so a link stops working as soon as the password changes (single use).
const resetSecretFor = (user) => `${process.env.JWT_SECRET}:reset:${user.password || ""}`;

const RESET_LINK_SENT = "If an account exists for that email, we've sent a password reset link.";
const RESET_COOLDOWN_MS = 60 * 1000;
const lastResetRequest = new Map(); // email -> timestamp, limits email spam

const generateResetPasswordLink = async (req, res) => {
    try {
        const email = normalizeEmail(req.body?.email);
        if (!email) {
            return res.status(400).json({ success: false, message: "Email is required" });
        }

        // Same answer whether or not the account exists, so this can't be used to
        // find out who is registered. The link itself only ever goes by email.
        res.status(200).json({ success: true, message: RESET_LINK_SENT });

        const now = Date.now();
        if (now - (lastResetRequest.get(email) || 0) < RESET_COOLDOWN_MS) return;
        lastResetRequest.set(email, now);
        setTimeout(() => lastResetRequest.delete(email), RESET_COOLDOWN_MS).unref();

        const user = await User.byEmail(email).select("+password");
        if (!user) return;

        const resetToken = jwt.sign({ id: user._id, purpose: "password-reset" }, resetSecretFor(user), { expiresIn: "15m" });
        const resetUrl = `${FRONTEND_URL}/reset-password?id=${user._id}&token=${resetToken}`;

        await sendEmail({
            to: user.email,
            subject: "Reset your AreyaAI password",
            text: `Hi ${user.fullName},\n\nUse this link to reset your AreyaAI password (valid for 15 minutes):\n${resetUrl}\n\nIf you didn't ask for this, you can ignore this email.`,
            html: `<p>Hi ${escapeHtml(user.fullName)},</p>
<p>Use the link below to reset your AreyaAI password. It is valid for 15 minutes.</p>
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
        const { newPassword } = req.body ?? {};

        if (!id || !token || !newPassword) {
            return res.status(400).json({ success: false, message: "All fields are required" });
        }
        if (!validPassword(newPassword)) {
            return res.status(400).json({ success: false, message: "Password must be at least 8 characters and at most 72 bytes" });
        }

        if (typeof id !== "string" || !/^[a-f0-9]{24}$/i.test(id) || typeof token !== "string") return invalidLink();
        const user = await User.findById(id).select("+password");
        if (!user) return invalidLink();

        try {
            const payload = jwt.verify(token, resetSecretFor(user));
            if (payload.purpose !== "password-reset" || String(payload.id) !== String(user._id)) return invalidLink();
        } catch {
            return invalidLink(); // expired, tampered with, or already used
        }

        const result = await User.updateOne({ _id: id, password: user.password ?? null }, {
            $set: { password: await bcrypt.hash(newPassword, 10), accessToken: null }
        });
        if (!result.matchedCount) return invalidLink();
        clearAuthCookie(res);

        return res.status(200).json({ success: true, message: "Password reset successfully! Please log in with your new password." });
    } catch (error) {
        console.error("[PasswordReset] reset failed:", error);
        return res.status(500).json({ success: false, message: "Server error" });
    }
};

export { registerUser, loginUser, profile, updateProfile, deleteProfile, logoutProfile, generateResetPasswordLink, resetPassword };
