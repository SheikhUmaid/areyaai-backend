// Where the React app lives; social login and logout redirect here.
// Set FRONTEND_URL in .env (e.g. https://ailib-fe-dev.zinthlabs.in on the server).
export const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");
