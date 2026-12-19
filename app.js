import express from "express";
import "dotenv/config";
import userRouter from "./routes/user.router.js";
import promptRouter from "./routes/prompt.router.js";
import oauthRouter from "./routes/oauth.router.js";
import passport from "passport";
import session from "express-session";
import "./services/oauth.passport.js";
import cors from 'cors';
import cookeParser from "cookie-parser"
import { FRONTEND_URL, NETLIFY_ORIGIN } from "./utils/frontendUrl.js";

const app = express();

// Behind nginx/HTTPS: trust the proxy so req.protocol is https. Passport needs this to
// build the right callback URLs (https://.../auth/google/callback, /auth/facebook/callback).
app.set('trust proxy', 1);

app.use(cors({
    origin: [
        FRONTEND_URL,
        NETLIFY_ORIGIN,
        'http://localhost:5173',
        "https://ailib-fe-dev.zinthlabs.in",
        "http://ailib-fe-dev.zinthlabs.in",
        "https://ailib-be-dev.zinthlabs.in",
        "http://ailib-be-dev.zinthlabs.in",
    ],
    credentials: true,               // Allow cookies to be sent across ports
}));

app.use(express.json());
app.use(cookeParser())
// The session only holds the short-lived OAuth `state` (CSRF check) during social login.
app.use(
    session({
        secret: process.env.SESSION_SECRET,
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true,
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production',
            maxAge: 10 * 60 * 1000, // 10 minutes is plenty for a login round-trip
        },
    })
);

app.use(passport.initialize());
app.use(passport.session());


// routers
app.use("/api/users", userRouter);
app.use("/api/prompts", promptRouter);

// Social login: /google, /facebook and their /auth/<provider>/callback routes
app.use(oauthRouter);

// Check current logged-in user route (session-based, legacy utility)
app.get('/current-user', (req, res) => {
    if (req.isAuthenticated()) {
        res.json({ success: true, user: req.user });
    } else {
        res.status(401).json({ success: false, message: 'Not authenticated' });
    }
});

// Logout Route (legacy; the app uses POST /api/users/logout)
app.get('/logout', (req, res, next) => {
    req.logout((err) => {
        if (err) return next(err);
        res.redirect(`${FRONTEND_URL}/login`);
    });
});


export default app;
