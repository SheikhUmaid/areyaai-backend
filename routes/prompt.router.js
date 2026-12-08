import { Router } from "express";
import authMiddleware from "../middlewares/auth.middleware.js";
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


router.get('/scroll', getPromptsForInfiniteScroll);
router.get('/scroll-images', getImagesPromptsForInfiniteScroll);
router.get('/scroll-videos', getVideosPromptsForInfiniteScroll);
router.get('/trending/copied', getMostCopiedPrompts)
router.get('/trending/liked', getMostLikedPrompts)
router.get('/trending/saved', getMostSavedPrompts)
router.get('/getRelatedPrompts/:id', getRelatedPrompts)
router.get("/prompt/:promptId", getPromptById);
router.get("/search", getPromptByQuery); // public: used on Explore/Search/Trending, needs no user

router.use(authMiddleware);




router.post("/upload", localStorage.single("image"), uploadPrompt);
router.post("/toggle-save/:promptId", toggleSavePrompt);
router.post("/toggle-like/:promptId", toggleLikePrompt);
router.get("/saved", getSavedPrompts);
router.get("/user/:userId", getPromptsByUserId);
router.put("/prompt/:promptId", localStorage.single("image"), updatePrompt);
router.delete("/prompt/:promptId", deletePrompt);



export default router;