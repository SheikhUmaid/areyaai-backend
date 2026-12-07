import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import User from '../models/user.model.js'
import jwt from "jsonwebtoken"
// Import your User model here (e.g., import User from '../models/User.js';)

passport.use(
    new GoogleStrategy(
        {
            clientID: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
            callbackURL: '/auth/google/callback',
        },
        async (accessToken, refreshToken, profile, done) => {
            try {
                // Check if user already exists in your database by Google ID or Email
                let user = await User.findOne({ googleId: profile.id });

                if (!user) {
                    // If not, create a new user in your database
                    user = await User.create({
                        googleId: profile.id,
                        fullName: profile.displayName,
                        email: profile.emails[0].value,
                    });
                }

                const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
                    expiresIn: "100d",
                });

                // For testing/demonstration, we pass the profile directly:
                return done(null, profile);
            } catch (error) {
                return done(error, null);
            }
        }
    )
);

// Serialize user instance into session
passport.serializeUser((user, done) => {
    done(null, user);
});

// Deserialize user instance from session
passport.deserializeUser((user, done) => {
    done(null, user);
});