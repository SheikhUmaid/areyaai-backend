export const NETLIFY_ORIGIN = "https://areyaai.netlify.app";
const localOrigin = "http://localhost:5173";
const configured = process.env.FRONTEND_URL?.trim().replace(/\/+$/, "");

// Ignore the initial localhost setting on Render so redirects and reset links reach the deployed app.
const deployed = process.env.RENDER === "true" || process.env.NODE_ENV === "production";
export const FRONTEND_URL = deployed && (!configured || configured === localOrigin)
    ? NETLIFY_ORIGIN
    : configured || localOrigin;
