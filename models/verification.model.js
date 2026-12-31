import mongoose from "mongoose";

const verificationSchema = new mongoose.Schema({
    email: { type: String, unique: true, required: true },
    digest: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    sentAt: Date,
    expiresAt: { type: Date, expires: 0 }
});

export default mongoose.model("Verification", verificationSchema);
