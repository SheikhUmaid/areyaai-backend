import multer from "multer";
import {v4 as uuidv4} from "uuid";

const ALLOWED_TYPES = [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/webm',
    'video/ogg',
];

const storage = multer.diskStorage({
    destination(_, __, cb) {
        cb(null, "./promptImages");
    },
    filename(_, file, cb) {
        cb(null, "" + uuidv4() + "-" + file.originalname);
    }
});

const fileFilter = (_, file, cb) => {
    if (ALLOWED_TYPES.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error(`Unsupported file type: ${file.mimetype}. Allowed: JPG, PNG, WebP, GIF, MP4, WebM`), false);
    }
};

const localStorage = multer({ storage, fileFilter, limits: { fileSize: 50 * 1024 * 1024 } }); // 50MB limit
export default localStorage;