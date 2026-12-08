import { access, unlink } from "fs/promises";
import sharp from "sharp";
import Prompt from "../models/prompt.model.js";
import { uploadToCloudinary } from "./cloudinary.service.js";

/**
 * In-process background upload queue (replaces Redis/BullMQ).
 *
 * The HTTP request saves the prompt and returns immediately; the cover file is
 * compressed and uploaded to Cloudinary here, off the request path. Heavy work
 * doesn't block the event loop: sharp runs on libuv's thread pool and the
 * Cloudinary upload is network I/O.
 *
 * Durability: the pending file is recorded on the prompt (`pendingUpload`), so
 * if the server restarts mid-upload, resumePendingUploads() re-queues it.
 */

const CONCURRENCY = 2;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 5000;

const queue = [];
const queuedIds = new Set();
let running = 0;

export function enqueueUpload({ promptId, filePath, fileType }) {
    const id = String(promptId);
    if (queuedIds.has(id)) return;
    queuedIds.add(id);
    queue.push({ promptId: id, filePath, fileType, attempt: 1 });
    console.log(`[UploadQueue] queued ${id} (waiting: ${queue.length}, running: ${running})`);
    drain();
}

function drain() {
    while (running < CONCURRENCY && queue.length > 0) {
        const job = queue.shift();
        running++;
        processJob(job)
            .then(() => queuedIds.delete(job.promptId))
            .catch((error) => {
                if (job.attempt < MAX_ATTEMPTS) {
                    console.warn(`[UploadQueue] ${job.promptId} attempt ${job.attempt} failed: ${error.message}; retrying`);
                    setTimeout(() => {
                        queue.push({ ...job, attempt: job.attempt + 1 });
                        drain();
                    }, RETRY_DELAY_MS * job.attempt);
                } else {
                    // pendingUpload is kept, so it is retried on the next server start.
                    queuedIds.delete(job.promptId);
                    console.error(`[UploadQueue] ${job.promptId} gave up after ${MAX_ATTEMPTS} attempts:`, error.message);
                }
            })
            .finally(() => {
                running--;
                drain();
            });
    }
}

async function processJob({ promptId, filePath, fileType }) {
    let uploadPath = filePath;
    let compressedPath = null;

    // Compress images before uploading (videos are uploaded as-is)
    if (fileType?.startsWith("image/") && fileType !== "image/gif") {
        compressedPath = `${filePath}.compressed.webp`;
        await sharp(filePath)
            .rotate() // respect EXIF orientation
            .resize({ width: 1920, height: 1920, fit: "inside", withoutEnlargement: true })
            .webp({ quality: 80, effort: 4 })
            .toFile(compressedPath);
        uploadPath = compressedPath;
    }

    const imageUrl = await uploadToCloudinary(uploadPath, "promptImages");

    const prompt = await Prompt.findByIdAndUpdate(promptId, {
        coverImage: imageUrl,
        isDone: true,
        $unset: { pendingUpload: 1 },
    });
    if (!prompt) console.warn(`[UploadQueue] prompt ${promptId} was deleted before its upload finished`);

    await removeFiles(filePath, compressedPath);
    console.log(`[UploadQueue] done ${promptId} -> ${imageUrl}`);
}

async function removeFiles(...paths) {
    for (const path of paths.filter(Boolean)) {
        try {
            await unlink(path);
        } catch (error) {
            if (error.code !== "ENOENT") console.error("[UploadQueue] failed to delete temp file:", error);
        }
    }
}

/** Re-queue uploads that were interrupted by a restart. Call once after the DB connects. */
export async function resumePendingUploads() {
    const pending = await Prompt.find({ isDone: false, "pendingUpload.filePath": { $exists: true } })
        .select("+pendingUpload");

    for (const prompt of pending) {
        const { filePath, fileType } = prompt.pendingUpload;
        try {
            await access(filePath);
            enqueueUpload({ promptId: prompt._id, filePath, fileType });
        } catch {
            console.error(`[UploadQueue] cannot resume ${prompt._id}: file ${filePath} is missing`);
        }
    }
    if (pending.length) console.log(`[UploadQueue] resumed ${pending.length} pending upload(s)`);
}
