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
    destination: "./promptImages",
    filename(_, file, cb) {
        cb(null, uuidv4());
    }
});

const fileFilter = (_, file, cb) => {
    if (ALLOWED_TYPES.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(Object.assign(new Error("Unsupported media type"), { status: 415 }));
    }
};

const localStorage = multer({ storage, fileFilter, limits: { fields: 12, fieldSize: 100000, files: 1, fileSize: 50 * 1024 * 1024 } }); // 50MB limit
export default localStorage;
