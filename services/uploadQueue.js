import { unlink } from "node:fs/promises";
import sharp from "sharp";
import Prompt from "../models/prompt.model.js";
import { uploadToCloudinary } from "./cloudinary.service.js";

export async function discard(path) {
    if (!path) return;
    try {
        await unlink(path);
    } catch (error) {
        if (error.code !== "ENOENT") console.warn("Temporary file cleanup failed", error.code);
    }
}

let running = 0;
export async function uploadCover(file) {
    if (running >= 2) throw Object.assign(new Error("Upload busy"), { status: 503 });
    running++;
    let compressed;
    try {
        const video = file.mimetype.startsWith("video/");
        if (!video && file.mimetype !== "image/gif") {
            compressed = file.path + ".webp";
            try {
                await sharp(file.path, { limitInputPixels: 50000000 }).rotate()
                    .resize({ width: 1920, height: 1920, fit: "inside", withoutEnlargement: true })
                    .webp({ quality: 80 }).toFile(compressed);
            } catch {
                throw Object.assign(new Error("Invalid image"), { status: 415 });
            }
        }
        return await uploadToCloudinary(compressed || file.path, "promptImages", {
            resource_type: video ? "video" : "image",
            allowed_formats: video ? ["mp4", "webm", "ogg", "ogv"] : ["webp", "gif"]
        });
    } finally {
        await discard(compressed);
        running--;
    }
}

// Recover older queued records only when the original file survived the restart.
export async function resumePendingUploads() {
    const pending = Prompt.find({ isDone: false, "pendingUpload.filePath": { $exists: true } })
        .select("+pendingUpload").cursor();
    for await (const prompt of pending) {
        const { filePath, fileType } = prompt.pendingUpload;
        try {
            const coverImage = await uploadCover({ path: filePath, mimetype: fileType });
            await Prompt.updateOne({ _id: prompt._id, "pendingUpload.filePath": filePath },
                { coverImage, isDone: true, $unset: { pendingUpload: 1 } });
            await discard(filePath);
        } catch {
            console.warn("Could not recover pending cover", prompt.id);
        }
    }
}
