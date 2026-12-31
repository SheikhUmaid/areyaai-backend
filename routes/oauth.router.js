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

    // Google still calls Render. Finish on the app origin where the browser
    // holds Passport's state cookie and can receive the API session cookie.
    const relayGoogle = provider === "google" && process.env.NODE_ENV === "production";
    const callback = `/auth/${provider}/callback`;
    const finish = relayGoogle ? "/auth/google/complete" : callback;
    if (relayGoogle) {
        router.get(callback, (req, res) => {
            res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
            if (req.query.error) return loginError(res, req.query.error === "access_denied" ? "google_cancelled" : "google");
            const { code, state } = req.query;
            if (typeof code !== "string" || !code || typeof state !== "string" || !state)
                return loginError(res, "session_expired");
            return res.redirect(FRONTEND_URL + finish + "?" + new URLSearchParams({ code, state }));
        });
    }

    router.get(finish, (req, res, next) => {
        if (relayGoogle) res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
        if (!enabledProviders.has(provider)) return loginError(res, `${provider}_unavailable`);

        if (req.query.error === "access_denied" || req.query.error_code === "200") {
            return loginError(res, provider + "_cancelled");
        }
        if (req.query.error || req.query.error_code) return loginError(res, provider);
        if (!req.query.code || typeof req.query.code !== "string" || typeof req.query.state !== "string") {
            return loginError(res, "session_expired");
        }
        passport.authenticate(provider, { session: false }, async (error, user, info, status) => {
            try {
                if (error) {
                    if (!(error instanceof OAuthLoginError)) console.error(`[OAuth] ${provider} login failed:`, error.name);
                    return loginError(res, error instanceof OAuthLoginError ? error.code : provider);
                }
                if (status === 403) return loginError(res, "session_expired");
                if (!user) return loginError(res, `${provider}_cancelled`);

                const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "100d" });
                user.accessToken = token;
                await user.save();
                setAuthCookie(res, token);
                return res.redirect(`${FRONTEND_URL}/explore`);
            } catch (callbackError) {
                console.error(`[OAuth] ${provider} callback error:`, callbackError.name);
                return loginError(res, provider);
            }
        })(req, res, next);
    });
}

export default router;
