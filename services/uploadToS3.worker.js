import { Worker } from "bullmq";
import Prompt from "../models/prompt.model.js";
import { redisConnection } from "./redis.server.js";
import { uploadPublicFile } from "./s3.service.js";
import { unlink } from "fs/promises"
import "dotenv/config";
import connectDB from "../database/db.connection.js";

await connectDB();

const uploadImageWorker = new Worker('upload-file-queue', async (job) => {
    try {
        const {
            id: promptId,
            filePath,
            filename,
            mimetype,
        } = job.data;

        console.log(`[UploadWorker] Processing job ${job.id}`, {
            promptId,
            filename,
        });

        let uploadPath = filePath;
        let compressedPath = null;

        // Compress images before uploading
        if (mimetype?.startsWith('image/')) {
            compressedPath = `${filePath}.compressed.webp`;

            await sharp(filePath)
                .rotate() // Respect EXIF orientation
                .resize({
                    width: 1920,
                    height: 1920,
                    fit: 'inside',
                    withoutEnlargement: true,
                })
                .webp({
                    quality: 80,
                    effort: 4,
                })
                .toFile(compressedPath);

            uploadPath = compressedPath;
        }

        const s3Key = `promptImages/${filename}`;

        const s3Url = await uploadPublicFile(
            uploadPath,
            process.env.AWS_BUCKET_NAME,
            s3Key,
            compressedPath ? 'image/webp' : mimetype
        );

        if (!s3Url) {
            throw new Error(`S3 upload failed for job ${job.id}`);
        }

        console.log('[UploadWorker] File uploaded successfully', {
            jobId: job.id,
            promptId,
            s3Key,
        });

        const prompt = await Prompt.findById(promptId);

        if (!prompt) {
            throw new Error(`Prompt not found: ${promptId}`);
        }

        prompt.coverImage = s3Url;
        prompt.isDone = true;

        await prompt.save();

        // Clean up temporary files
        for (const path of new Set([filePath, compressedPath].filter(Boolean))) {
            try {
                await unlink(path);
            } catch (cleanupError) {
                if (cleanupError.code !== 'ENOENT') {
                    console.error('Failed to delete temporary file:', cleanupError);
                }
            }
        }

        console.log('[UploadWorker] Job completed successfully', {
            jobId: job.id,
            promptId,
        });

    } catch (error) {
        console.error(`[UploadWorker] Job ${job.id} failed`, {
            error: error.message,
            stack: error.stack,
        });

        // Let BullMQ handle the failure/retry.
        throw error;
    }
}, { connection: redisConnection, concurrency: 5 });

// }, { connection: redisConnection, concurrency: 5 });