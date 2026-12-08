import 'dotenv/config'; // load .env before reading CLOUDINARY_* below, whatever the import order
import { v2 as cloudinary } from 'cloudinary';

if (
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
) {
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
        secure: true,
    });
} else {
    cloudinary.config({
        secure: true,
    });
}

/**
 * Uploads a file to Cloudinary and returns its secure public URL.
 *
 * @param {string} filePath - The local path to the file to upload.
 * @param {string} [folder='promptImages'] - The destination Cloudinary folder.
 * @param {object} [options={}] - Additional Cloudinary upload options.
 * @returns {Promise<string>} The secure URL of the uploaded asset.
 */
export const uploadToCloudinary = async (filePath, folder = 'promptImages', options = {}) => {
    try {
        const result = await cloudinary.uploader.upload(filePath, {
            folder,
            resource_type: 'auto',
            ...options,
        });

        console.log('Cloudinary Permanent Public URL:', result.secure_url);
        return result.secure_url;
    } catch (error) {
        console.error('Error uploading file to Cloudinary:', error);
        throw error;
    }
};
