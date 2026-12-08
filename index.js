import server from "./app.js";
import connectDB from "./database/db.connection.js";
import { resumePendingUploads } from "./services/uploadQueue.js";
const PORT = process.env.PORT || 5000;




connectDB().then(() => {
    server.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
    // Pick up cover uploads that were interrupted by a restart
    resumePendingUploads().catch((error) => console.error("Failed to resume pending uploads:", error));
}).catch((error) => {
    console.error("Failed to connect to the database:", error);
    process.exit(1);
});
