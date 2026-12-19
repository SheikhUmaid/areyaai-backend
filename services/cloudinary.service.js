import "dotenv/config";
import { v2 as cloudinary } from "cloudinary";

if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
        secure: true
    });
}

export async function uploadToCloudinary(path, folder, options) {
    try {
        const result = await cloudinary.uploader.upload(path, { folder, ...options });
        if (!result.secure_url) throw new Error("Missing media URL");
        return result.secure_url;
    } catch (error) {
        throw Object.assign(new Error("Media upload failed"), { status: error.http_code === 400 ? 415 : 502 });
    }
}
