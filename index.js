import server from "./app.js";
import connectDB from "./database/db.connection.js";
import { resumePendingUploads } from "./services/uploadQueue.js";
import { emailConfigured } from "./services/email.service.js";
for (const key of ["DATABASE_URL", "JWT_SECRET", "SESSION_SECRET"]) {
    if (!process.env[key]?.trim()) throw new Error("Missing required setting " + key);
}
const PORT = process.env.PORT || 5000;
if (!emailConfigured) console.warn("Password recovery is unavailable. Check settings with npm run smtp:verify.");

connectDB().then(() => {
    server.listen(PORT, () => {
        console.log(`AreyaAI is running on port ${PORT}`);
    });
    // Pick up cover uploads that were interrupted by a restart
    resumePendingUploads().catch((error) => console.error("Failed to resume pending uploads:", error));
}).catch((error) => {
    console.error("Failed to connect to the database:", error.name);
    process.exit(1);
});
