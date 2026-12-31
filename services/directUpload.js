import { v2 as cloudinary } from "cloudinary";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import "./cloudinary.service.js";

const formats = { video: ["mp4", "webm", "ogg", "ogv"], image: ["jpg", "jpeg", "png", "webp", "gif"] };
const maxBytes = 50 * 1024 * 1024;

export function signUpload(req, res) {
    const { kind, bytes, owner } = req.body ?? {};
    if (owner !== req.user.id) return res.status(403).json({ message: "Sign in to your original account to retry." });
    if (typeof kind !== "string" || !Object.hasOwn(formats, kind) || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > maxBytes) {
        return res.status(400).json({ message: "Choose an image or video up to 50 MB." });
    }
    const { api_secret, api_key, cloud_name } = cloudinary.config();
    if (!api_secret || !api_key || !cloud_name) return res.status(503).json({ message: "Media storage is unavailable." });
    const id = new mongoose.Types.ObjectId().toString();
    const fields = {
        public_id: "promptImages/" + id, timestamp: Math.floor(Date.now() / 1000),
        overwrite: "false", allowed_formats: formats[kind].join(",")
    };
    const ticket = jwt.sign({ id, kind, owner: req.user.id }, process.env.JWT_SECRET,
        { audience: "prompt-upload", expiresIn: "1h" });
    res.json({
        url: "https://api.cloudinary.com/v1_1/" + cloud_name + "/" + kind + "/upload",
        fields: { ...fields, api_key, signature: cloudinary.utils.api_sign_request(fields, api_secret) },
        ticket
    });
}

export function readTicket(ticket, userId) {
    try {
        const data = jwt.verify(ticket, process.env.JWT_SECRET, { audience: "prompt-upload" });
        if (data.owner === userId) return data;
    } catch { /* Invalid or expired upload authorization. */ }
    return null;
}

// Never trust a client-supplied media URL, size or format.
export async function verifiedAsset({ id, kind }) {
    const publicId = "promptImages/" + id;
    let asset;
    try {
        asset = await cloudinary.api.resource(publicId, { resource_type: kind, type: "upload" });
    } catch {
        throw Object.assign(new Error("Could not confirm upload"), { status: 502 });
    }
    if (asset.public_id !== publicId || asset.resource_type !== kind || !asset.secure_url ||
        !formats[kind].includes(asset.format) || !(asset.bytes > 0 && asset.bytes <= maxBytes)) {
        throw Object.assign(new Error("Invalid media"), { status: 415 });
    }
    return asset;
}
