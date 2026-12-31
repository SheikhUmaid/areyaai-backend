import { rateLimit } from "express-rate-limit";
import { signUpload } from "../services/directUpload.js";
import { Router } from "express";
import authMiddleware, { optionalAuth } from "../middlewares/auth.middleware.js";
import localStorage from "../middlewares/multer.middlware.js";
import {
    uploadPrompt,
    toggleSavePrompt,
    toggleLikePrompt,
    getSavedPrompts,
    getPromptsForInfiniteScroll,
    getImagesPromptsForInfiniteScroll,
    getVideosPromptsForInfiniteScroll,
    getPromptsByUserId,
    getPromptById,
    getPromptByQuery,
    updatePrompt,
    deletePrompt,
    getMostCopiedPrompts,
    getMostLikedPrompts,
    getMostSavedPrompts,
    getRelatedPrompts
} from "../controllers/prompt.controller.js";


const router = Router();
for (const name of ["id", "userId", "promptId"]) router.param(name, (req, res, next, value) => {
    if (!/^[a-f0-9]{24}$/i.test(value)) return res.status(400).json({ message: "Invalid ID" });
    next();
});
router.use((req, res, next) => {
    if (Object.values(req.query).some(value => typeof value !== "string" || value.length > 512)) {
        return res.status(400).json({ message: "Invalid query" });
    }
    next();
});


router.get('/scroll', getPromptsForInfiniteScroll);
router.get('/scroll-images', getImagesPromptsForInfiniteScroll);
router.get('/scroll-videos', getVideosPromptsForInfiniteScroll);
router.get('/trending/copied', getMostCopiedPrompts)
router.get('/trending/liked', getMostLikedPrompts)
router.get('/trending/saved', getMostSavedPrompts)
router.get('/getRelatedPrompts/:id', getRelatedPrompts)
router.get("/prompt/:promptId", optionalAuth, getPromptById);
router.get("/search", getPromptByQuery); // public: used on Explore/Search/Trending, needs no user

router.use(authMiddleware);




router.post("/upload-signature", rateLimit({
    windowMs: 60000, limit: 10, keyGenerator: req => req.user.id,
    message: { message: "Too many uploads. Please wait a minute." }
}), signUpload);
router.post("/upload", localStorage.single("image"), uploadPrompt);
router.post("/toggle-save/:promptId", toggleSavePrompt);
router.post("/toggle-like/:promptId", toggleLikePrompt);
router.get("/saved", getSavedPrompts);
router.get("/user/:userId", getPromptsByUserId);
router.put("/prompt/:promptId", localStorage.single("image"), updatePrompt);
router.delete("/prompt/:promptId", deletePrompt);



export default router;
