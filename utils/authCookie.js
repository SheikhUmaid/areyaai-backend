// Shared settings for the `token` auth cookie, so login, Google login and logout agree.
//
// Browsers drop a cookie marked SameSite=None unless it is also Secure (HTTPS).
// Locally the site runs on plain http://localhost, where SameSite=Lax works because
// localhost:5173 and localhost:5000 count as the same site. In production (HTTPS),
// keep SameSite=None + Secure so the cookie also works across domains.
const isProduction = () => process.env.NODE_ENV === "production";

export const authCookieOptions = () => ({
    httpOnly: true, // JavaScript can't read it (XSS protection)
    secure: isProduction(),
    sameSite: isProduction() ? "none" : "lax",
    path: "/",
});

export const AUTH_COOKIE_MAX_AGE = 100 * 24 * 60 * 60 * 1000; // 100 days, matches the JWT expiry

export const setAuthCookie = (res, token) =>
    res.cookie("token", token, { ...authCookieOptions(), maxAge: AUTH_COOKIE_MAX_AGE });

export const clearAuthCookie = (res) => res.clearCookie("token", authCookieOptions());
