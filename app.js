import "dotenv/config";
import express from "express";
import mongoose from "mongoose";
import session from "express-session";
import { MongoStore } from "connect-mongo";
import passport from "passport";
import cors from "cors";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import userRouter from "./routes/user.router.js";
import promptRouter from "./routes/prompt.router.js";
import oauthRouter from "./routes/oauth.router.js";
import authMiddleware, { optionalAuth } from "./middlewares/auth.middleware.js";
import { FRONTEND_URL, NETLIFY_ORIGIN } from "./utils/frontendUrl.js";
import { clearAuthCookie } from "./utils/authCookie.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
const origins = new Set([FRONTEND_URL, NETLIFY_ORIGIN, "http://localhost:5173"]);
app.use(cors({ origin: [...origins], credentials: true }));
app.use((req, res, next) => {
    const origin = req.get("origin");
    if (origin && !origins.has(origin) && !["GET", "HEAD"].includes(req.method)) {
        return res.status(403).json({ message: "Origin not allowed" });
    }
    next();
});
app.use(express.json());
app.use(cookieParser());
app.use(passport.initialize());

app.get("/", (_, res) => res.json({ service: "AreyaAI API" }));
app.get("/health", (_, res) => {
    const ready = mongoose.connection.readyState === 1;
    res.status(ready ? 200 : 503).json({ ready });
});

app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
});
app.use(["/api/users/verification-code", "/api/users/login", "/api/users/register", "/api/users/generateResetLink", "/api/users/resetPassword"],
    rateLimit({ windowMs: 900000, limit: 30, skipSuccessfulRequests: false,
        message: { message: "Too many requests. Try again in 15 minutes." } }));
app.use("/api/users", userRouter);
app.use("/api/prompts", promptRouter);

// Only OAuth needs server-side state. The database connects before the listener starts.
let oauthSession;
app.use(["/google", "/facebook", "/auth"], (req, res, next) => {
    oauthSession ??= session({
        store: MongoStore.create({ client: mongoose.connection.getClient(), ttl: 600 }),
        secret: process.env.SESSION_SECRET,
        resave: false,
        saveUninitialized: false,
        cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 600000 }
    });
    oauthSession(req, res, next);
});
app.use(oauthRouter);
app.get("/current-user", authMiddleware, (req, res) => res.json({ success: true, user: req.user }));
app.get("/logout", optionalAuth, async (req, res) => {
    if (req.user) await req.user.updateOne({ $set: { accessToken: null } });
    clearAuthCookie(res);
    res.redirect(FRONTEND_URL + "/login");
});

app.use((_, res) => res.status(404).json({ message: "Route not found" }));
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.name === "MulterError") {
        return res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ message: err.message });
    }
    if (err.status === 503) return res.status(503).json({ message: "Upload busy. Please retry." });
    if (err.status === 502) return res.status(502).json({ message: "Media upload failed" });
    if (err.code === 11000) return res.status(409).json({ message: "Record already exists" });
    if (err.name === "ValidationError" || err.name === "CastError" || err.status === 400)
        return res.status(400).json({ message: "Invalid request data" });
    if (err.status === 415) return res.status(415).json({ message: "Unsupported media type" });
    if (err.status === 413) return res.status(413).json({ message: "Request too large" });
    console.error("AreyaAI request failed", err.name, err.code);
    res.status(500).json({ message: "Server error" });
});

export default app;
