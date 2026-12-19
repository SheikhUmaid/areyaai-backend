import "dotenv/config";
import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import { Strategy as FacebookStrategy } from "passport-facebook";
import User from "../models/user.model.js";

/**
 * Social login (Google + Facebook).
 *
 * A provider is only switched on when its keys are in .env, so the server still
 * starts without them; its button then returns the user to the login page with
 * an "unavailable" message instead of crashing.
 */

const isSet = (value) => Boolean(value && !/^(your_|replace_me)/.test(value));

export const enabledProviders = new Set();

// Error codes used in `?error=<code>` on the frontend login page.
export class OAuthLoginError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}

/**
 * Find the user for a social profile, linking or creating the account as needed.
 * @param {"googleId"|"facebookId"} idField
 */
async function findOrCreateUser({ idField, providerId, email, emailVerified, fullName }) {
    let user = await User.findOne({ [idField]: providerId });
    if (user) return user;

    if (idField === "googleId" && !emailVerified) {
        throw new OAuthLoginError("email_unverified", "Google did not verify this address");
    }
    if (!email) {
        throw new OAuthLoginError("no_email", "The provider did not share an email address");
    }

    // Already registered with this email (password or the other provider): link the
    // account, but only when the provider has verified the email, so nobody can take
    // over an account by putting someone else's address on their social profile.
    user = await User.byEmail(email);
    if (user) {
        if (!emailVerified || (user[idField] && user[idField] !== providerId)) {
            throw new OAuthLoginError("email_unverified", "Email is not verified with the provider");
        }
        user[idField] = providerId;
        await user.save();
        return user;
    }

    return User.create({ [idField]: providerId, email, fullName: fullName || email.split("@")[0] });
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
                callbackURL: "/auth/google/callback",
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
                callbackURL: "/auth/facebook/callback",
                profileFields: ["id", "displayName", "emails"],
                graphAPIVersion: process.env.FACEBOOK_GRAPH_API_VERSION || "v23.0",
                enableProof: true, // sign Graph API calls with the app secret
                proxy: true,
                state: true,
            },
            // Facebook only returns an email the person has confirmed.
            verify("facebookId", () => true)
        )
    );
    enabledProviders.add("facebook");
}

console.log(`[OAuth] social login enabled for: ${[...enabledProviders].join(", ") || "none (add keys to .env)"}`);

// Only used by the legacy /current-user and /logout routes; social login itself uses the JWT cookie.
