import express from "express";
import "dotenv/config";
import userRouter from "./routes/user.router.js";
import promptRouter from "./routes/prompt.router.js";
import passport from "passport";
import session from "express-session";
import './services/Oauth.google.js'
import User from "./models/user.model.js";
import jwt from "jsonwebtoken"
import cors from 'cors';
import cookeParser from "cookie-parser"
const app = express();
app.use(cors({
    origin: [
        'http://localhost:5173',
        "https://ailib-fe-dev.zinthlabs.in",
        "http://ailib-fe-dev.zinthlabs.in",
        "https://ailib-be-dev.zinthlabs.in",
        "http://ailib-be-dev.zinthlabs.in",
            ], // Your React frontend URL
    credentials: true,               // Allow cookies to be sent across ports
}));

// 
app.use(express.json());
app.use(cookeParser())
app.use(
    session({
        secret: process.env.SESSION_SECRET,
        resave: false,
        saveUninitialized: false,
    })
);

// Initialize Passport and restore session
app.use(passport.initialize());
app.use(passport.session());


// routers
app.use("/api/users", userRouter);
app.use("/api/prompts", promptRouter);

// Mount Auth Routes






app.get('/checkCredentials', (req, res) => {

    console.log("++++++++",req.cookies)
    return res.send("check terminal console");


})







app.get(
    '/google',
    passport.authenticate('google', { scope: ['profile', 'email'] })
);

// 2. Google Callback Route
app.get(
    '/auth/google/callback',
    passport.authenticate('google', {
        failureRedirect: '/login-failed',
    }),
    async (req, res) => {
        // Successful authentication, redirect to your frontend dashboard/home

        const gid = req.user.id


        const user = await User.findOne({
            googleId: gid

        })

        const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
            expiresIn: "100d",
        });
        
        res.cookie('token', token, {
            httpOnly: true,                  // Prevents JavaScript from reading the cookie (XSS protection)
            secure: process.env.NODE_ENV === 'production', // Use true in production with HTTPS
            sameSite: 'lax',                 // Cross-site protection
            maxAge: 100 * 24 * 60 * 60 * 1000, // 100 days in milliseconds
        });

        user.accessToken = token;

        await user.save();

        // Redirect to the explore page (dashboard)
        return res.redirect('http://localhost:5173/explore');
    }
);

// 3. Check current logged-in user route (optional utility)
app.get('/current-user', (req, res) => {
    if (req.isAuthenticated()) {
        res.json({ success: true, user: req.user });
    } else {
        res.status(401).json({ success: false, message: 'Not authenticated' });
    }
});

// 4. Logout Route
app.get('/logout', (req, res, next) => {
    req.logout((err) => {
        if (err) return next(err);
        res.redirect('http://localhost:5173/login');
    });
});




export default app;