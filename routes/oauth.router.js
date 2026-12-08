import { Router } from "express";
import passport from "passport";
import jwt from "jsonwebtoken";
import { enabledProviders, OAuthLoginError } from "../services/oauth.passport.js";
import { setAuthCookie } from "../utils/authCookie.js";
import { FRONTEND_URL } from "../utils/frontendUrl.js";

/**
 * Social login routes. The frontend sends the browser to `${VITE_BASE_URL}/<provider>`;
 * the provider sends it back to /auth/<provider>/callback, where we set the JWT cookie
 * (same as email login) and redirect to the app. On failure we redirect to
 * /login?error=<code> and the login page shows a message.
 */

const PROVIDERS = {
    google: { scope: ["profile", "email"] },
    facebook: { scope: ["email"] },
};

const router = Router();
const loginError = (res, code) => res.redirect(`${FRONTEND_URL}/login?error=${encodeURIComponent(code)}`);

for (const [provider, { scope }] of Object.entries(PROVIDERS)) {
    // 1. Start: send the user to Google/Facebook
    router.get(`/${provider}`, (req, res, next) => {
        if (!enabledProviders.has(provider)) return loginError(res, `${provider}_unavailable`);
        passport.authenticate(provider, { scope, session: false })(req, res, next);
    });

    // 2. Callback: provider sends the user back here
    router.get(`/auth/${provider}/callback`, (req, res, next) => {
        if (!enabledProviders.has(provider)) return loginError(res, `${provider}_unavailable`);

        passport.authenticate(provider, { session: false }, async (error, user) => {
            try {
                if (error) {
                    if (!(error instanceof OAuthLoginError)) console.error(`[OAuth] ${provider} login failed:`, error);
                    return loginError(res, error instanceof OAuthLoginError ? error.code : provider);
                }
                // No user and no error: the person cancelled or denied access
                if (!user) return loginError(res, `${provider}_cancelled`);

                const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "100d" });
                user.accessToken = token;
                await user.save();
                setAuthCookie(res, token);
                return res.redirect(`${FRONTEND_URL}/explore`);
            } catch (callbackError) {
                console.error(`[OAuth] ${provider} callback error:`, callbackError);
                return loginError(res, provider);
            }
        })(req, res, next);
    });
}

export default router;
