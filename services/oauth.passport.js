import "dotenv/config";
import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import { Strategy as FacebookStrategy } from "passport-facebook";
import { FRONTEND_URL } from "../utils/frontendUrl.js";
import User from "../models/user.model.js";

/**
 * Social login (Google + Facebook).
 *
 * A provider is only switched on when its keys are in .env, so the server still
 * starts without them; its button then returns the user to the login page with
 * an "unavailable" message instead of crashing.
 */

const callbackOrigin = process.env.NODE_ENV === "production" ? FRONTEND_URL : "";
const googleOrigin = process.env.NODE_ENV === "production"
    ? (process.env.RENDER_EXTERNAL_URL || "https://areyaai-backend.onrender.com").replace(/\/+$/, "")
    : "";
const isSet = (value) => Boolean(value && !/^(your_|replace_me)/.test(value));

export const enabledProviders = new Set();

// Error codes used in `?error=<code>` on the frontend login page.
export class OAuthLoginError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}

// A provider ID identifies a returning user. Matching email alone never grants
// access to a pre-existing password or other provider account.
async function findOrCreateUser({ idField, providerId, email, emailVerified, fullName }) {
    if (typeof providerId !== "string" || !providerId.trim()) {
        throw new OAuthLoginError("invalid_profile", "Missing provider ID");
    }
    const existing = await User.findOne({ [idField]: providerId });
    if (existing) return existing;
    if (!email || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) || email.length > 254) {
        throw new OAuthLoginError("no_email", "A valid email is required");
    }
    if (idField === "googleId" && !emailVerified) {
        throw new OAuthLoginError("email_unverified", "Google did not verify this address");
    }
    const conflict = () => new OAuthLoginError("account_exists", "Use your existing sign-in method");
    if (await User.byEmail(email)) throw conflict();
    try {
        return await User.create({ [idField]: providerId, email, fullName: fullName?.trim() || email.split("@")[0] });
    } catch (error) {
        if (error.code !== 11000) throw error;
        const concurrent = await User.findOne({ [idField]: providerId });
        if (concurrent) return concurrent;
        throw conflict();
    }
}

const verify = (idField, getEmailVerified) => async (accessToken, refreshToken, profile, done) => {
    try {
        const email = profile.emails?.[0]?.value?.trim().toLowerCase();
        const user = await findOrCreateUser({
            idField,
            providerId: profile.id,
            email,
            emailVerified: getEmailVerified(profile),
            fullName: profile.displayName,
        });
        done(null, user);
    } catch (error) {
        done(error);
    }
};

if (isSet(process.env.GOOGLE_CLIENT_ID) && isSet(process.env.GOOGLE_CLIENT_SECRET)) {
    passport.use(
        new GoogleStrategy(
            {
                clientID: process.env.GOOGLE_CLIENT_ID,
                clientSecret: process.env.GOOGLE_CLIENT_SECRET,
                callbackURL: googleOrigin + "/auth/google/callback",
                proxy: true, // behind nginx/HTTPS, build the callback URL from X-Forwarded-Proto/Host
                state: true, // CSRF protection for the login round-trip
            },
            verify("googleId", (profile) => profile._json?.email_verified === true)
        )
    );
    enabledProviders.add("google");
}

if (isSet(process.env.FACEBOOK_APP_ID) && isSet(process.env.FACEBOOK_APP_SECRET)) {
    passport.use(
        new FacebookStrategy(
            {
                clientID: process.env.FACEBOOK_APP_ID,
                clientSecret: process.env.FACEBOOK_APP_SECRET,
                callbackURL: callbackOrigin + "/auth/facebook/callback",
                profileFields: ["id", "displayName", "emails"],
                graphAPIVersion: process.env.FACEBOOK_GRAPH_API_VERSION || "v23.0",
                enableProof: true, // sign Graph API calls with the app secret
                proxy: true,
                state: true,
            },
            verify("facebookId", () => false)
        )
    );
    enabledProviders.add("facebook");
}

console.log(`[OAuth] social login enabled for: ${[...enabledProviders].join(", ") || "none (add keys to .env)"}`);
