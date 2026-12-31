import { createHmac, randomInt } from "node:crypto";
import Verification from "../models/verification.model.js";
import bcrypt from "bcrypt";
import User from "../models/user.model.js";
import jwt from "jsonwebtoken";
import { setAuthCookie, clearAuthCookie } from "../utils/authCookie.js";
import { emailConfigured } from "../services/email.service.js";
import { sendVerificationCode, resetMinutes, sendResetLink, sendResetConfirmation } from "../services/accountMail.js";

function normalizeEmail(value) {
    if (typeof value !== "string" || value.length > 254) return "";
    const email = value.trim().toLowerCase();
    const [local, domain, extra] = email.split("@");
    if (!local || !domain || extra !== undefined || local.length > 64 ||
        !/^[a-z0-9!#$%&'*+/=?^_{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_{|}~-]+)*$/.test(local)) return "";
    const labels = domain.split(".");
    return labels.length > 1 && labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) &&
        !/^\d+$/.test(labels.at(-1)) ? email : "";
}

const validPassword = value => typeof value === "string" && value.length >= 8 && Buffer.byteLength(value) <= 72;
const validName = value => typeof value === "string" && value.trim().length > 0 && value.length <= 150;

const codeDigest = (email, code) => createHmac("sha256", process.env.JWT_SECRET)
    .update("verify:" + email + ":" + code).digest("hex");
const mailUnavailable = res => res.status(503).json({
    success: false, message: "We couldn't send the email. Please try again later."
});

export async function requestCode(req, res) {
    const email = normalizeEmail(req.body?.email);
    if (!email) return res.status(400).json({ message: "Enter a valid email address" });
    if (!emailConfigured) return mailUnavailable(res);
    if (await User.byEmail(email)) return res.status(409).json({ message: "User already exists. Try logging in." });
    const code = String(randomInt(100000, 1000000));
    const digest = codeDigest(email, code);
    const now = Date.now();
    try {
        await Verification.updateOne({ email, sentAt: { $lt: new Date(now - 60000) } }, {
            $set: { digest, sentAt: new Date(now), expiresAt: new Date(now + 600000), attempts: 0 }
        }, { upsert: true });
    } catch (error) {
        if (error.code !== 11000) throw error;
        return res.status(429).json({ message: "Wait a minute before requesting another code." });
    }
    try {
        await sendVerificationCode(email, code);
    } catch (error) {
        console.error("[Verification] send failed", error.code || error.name);
        await Verification.deleteOne({ email, digest });
        return mailUnavailable(res);
    }
    res.status(202).json({ message: "Check your email for a verification code." });
}

async function consumeCode(email, code) {
    if (typeof code !== "string" || !/^\d{6}$/.test(code)) return false;
    const challenge = await Verification.findOneAndUpdate(
        { email, attempts: { $lt: 5 }, expiresAt: { $gt: new Date() } },
        { $inc: { attempts: 1 } }, { returnDocument: "after" });
    if (!challenge || challenge.digest !== codeDigest(email, code)) return false;
    const consumed = await Verification.deleteOne({ _id: challenge._id, digest: challenge.digest });
    return consumed.deletedCount === 1;
}

async function registerUser(req, res) {
    const { fullName, password, code } = req.body ?? {};
    const email = normalizeEmail(req.body?.email);
    if (!validName(fullName) || !email)
        return res.status(400).json({ message: "A name and valid email are required" });
    if (!validPassword(password))
        return res.status(400).json({ message: "Password must be at least 8 characters and at most 72 bytes" });
    if (await User.byEmail(email)) return res.status(409).json({ message: "User already exists" });
    if (!await consumeCode(email, code))
        return res.status(400).json({ message: "Incorrect or expired code. Request a new code after five attempts." });
    const user = new User({ fullName: fullName.trim(), email, password });
    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "100d" });
    user.accessToken = token;
    await user.save();
    setAuthCookie(res, token);
    res.status(201).json({ message: "Email verified", user });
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
    res.json({ user });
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
        if (address !== user.email.toLowerCase() && !await consumeCode(address, req.body.code))
            return res.status(400).json({ message: "Verify the new email address first." });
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

const RESET_LINK_SENT = "If an account exists for that email, check your inbox for a reset link.";
const RESET_COOLDOWN_MS = 60 * 1000;
const lastResetRequest = new Map(); // email -> timestamp, limits email spam

const generateResetPasswordLink = async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    if (!email) return res.status(400).json({ success: false, message: "Enter a valid email address" });
    if (!emailConfigured) return mailUnavailable(res);
    const accepted = () => res.json({ success: true, message: RESET_LINK_SENT });
    if (lastResetRequest.has(email)) return accepted();
    lastResetRequest.set(email, Date.now());
    try {
        const user = await User.byEmail(email).select("+password");
        if (user) {
            const token = jwt.sign({ id: user._id, purpose: "password-reset" }, resetSecretFor(user),
                { expiresIn: resetMinutes + "m" });
            await sendResetLink(user, token);
        }
        setTimeout(() => lastResetRequest.delete(email), RESET_COOLDOWN_MS).unref();
        return accepted();
    } catch (error) {
        lastResetRequest.delete(email);
        console.error("[PasswordReset] send failed", error.code || error.name);
        return mailUnavailable(res);
    }
};

const resetPassword = async (req, res) => {
    const invalidLink = () => res.status(400).json({ success: false, message: "Invalid or expired password reset link" });
    try {
        // id and token come from the link's query string (?id=...&token=...)
        const { id, token } = req.body?.token ? req.body : req.query;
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

        // A delivery failure must never turn a completed password change into an API error.
        if (emailConfigured) sendResetConfirmation(user.email).catch(error =>
            console.error("[PasswordReset] could not send confirmation", error.code || error.name, error.responseCode || ""));

        return res.status(200).json({ success: true, message: "Password reset successfully! Please log in with your new password." });
    } catch (error) {
        console.error("[PasswordReset] reset failed:", error);
        return res.status(500).json({ success: false, message: "Server error" });
    }
};

export { registerUser, loginUser, profile, updateProfile, deleteProfile, logoutProfile, generateResetPasswordLink, resetPassword };
