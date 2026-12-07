import server from "./app.js";
import connectDB from "./database/db.connection.js";
const PORT = process.env.PORT || 5000;




connectDB().then(() => {
    server.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
}).catch((error) => {
    console.error("Failed to connect to the database:", error);
    process.exit(1);
});
