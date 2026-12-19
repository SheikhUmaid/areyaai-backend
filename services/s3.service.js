import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { readFile } from 'node:fs/promises';
import path from 'path';

// 1. Initialize the S3 Client
// In production, rely on environment variables (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY) 
// rather than hardcoding credentials.
const s3Client = new S3Client({
    region: process.env.AWS_REGION || 'us-east-1',
    
});

/**
 * Uploads a file to AWS S3.
 * 
 * @param {string} filePath - The local path to the file you want to upload.
 * @param {string} bucketName - The destination S3 bucket.
 * @param {string} s3Key - The name the file will be saved as in S3 (e.g., 'images/pic.jpg').
 */
export const uploadFile = async (filePath, bucketName, s3Key) => {
    try {
        // Read the file from the local disk
        const fileContent = await readFile(filePath); //

        // Prepare the upload parameters
        const params = {
            Bucket: bucketName,
            Key: s3Key,
            Body: fileContent,
            ContentType: 'application/octet-stream', // Highly recommended to explicitly set this
        };

        // Create the command and send it
        const command = new PutObjectCommand(params);
        const response = await s3Client.send(command);

        console.log(`Successfully uploaded ${s3Key} to ${bucketName}`);
        return response;
        
    } catch (error) {
        console.error("Error uploading file: ", error);
        throw error;
    }
};

// Usage Example:
// uploadFile('./local-folder/my-image.png', 'my-app-bucket', 'uploads/my-image.png');



export const uploadPublicFile = async (filePath, bucketName, s3Key, contentType) => {
    try {
        const fileContent = await readFile(filePath);

        const params = {
            Bucket: bucketName,
            Key: s3Key,
            Body: fileContent,
            ContentType: contentType, // e.g., 'image/png' or 'image/jpeg'
            // ACL: 'public-read', // <--- This makes the uploaded file public permanently
        };

        const command = new PutObjectCommand(params);
        await s3Client.send(command);

        // Construct and return the permanent, non-expiring public URL
        const publicUrl = `https://${bucketName}.s3.${await s3Client.config.region()}.amazonaws.com/${s3Key}`;
        
        console.log("Permanent Public URL:", publicUrl);
        return publicUrl;

    } catch (error) {
        console.error("Error uploading public file: ", error);
        throw error;
    }
};
