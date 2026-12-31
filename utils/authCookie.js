// Shared settings for the `token` auth cookie, so login, Google login and logout agree.
//
// Netlify proxies API and OAuth routes on the same origin as the app.
const isProduction = () => process.env.NODE_ENV === "production";

export const authCookieOptions = () => ({
    httpOnly: true, // JavaScript can't read it (XSS protection)
    secure: isProduction(),
    sameSite: "lax",
    path: "/",
});

export const AUTH_COOKIE_MAX_AGE = 100 * 24 * 60 * 60 * 1000; // 100 days, matches the JWT expiry

export const setAuthCookie = (res, token) =>
    res.cookie("token", token, { ...authCookieOptions(), maxAge: AUTH_COOKIE_MAX_AGE });

export const clearAuthCookie = (res) => res.clearCookie("token", authCookieOptions());
