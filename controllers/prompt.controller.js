
import Prompt from "../models/prompt.model.js";
import User from "../models/user.model.js";
import { uploadFile, uploadPublicFile } from "../services/s3.service.js";
import SavedPrompt from "../models/savedPrompts.model.js";
import LikedPrompts from "../models/likedPrompts.model.js";
import { unlink } from "fs/promises"
import { pushToQueue } from "../services/uploadToS3.producer.js";
const uploadPrompt = async (req, res) => {
    try {
        const { promptTitle, promptDescription, promptContent, aiTool, category, type } = req.body;

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Cover image is required'
            });
        }

        if (!promptTitle || !promptDescription || !promptContent || !aiTool || !category) {
            return res.status(400).json({
                success: false,
                message: 'All fields are required'
            });
        }


        const user = req.user;

        if (!user) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized'
            });
        }

        if (!user._id) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized'
            });
        }

        const userFromDB = await User.findById(req.user._id);
        if (!userFromDB) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        // const response = await uploadFile(req.file.path, process.env.AWS_BUCKET_NAME, `promptImages/${req.file.filename}`);
        // const response = await uploadPublicFile(req.file.path, process.env.AWS_BUCKET_NAME, `promptImages/${req.file.filename}`, req.file.mimetype);

        // if (!response) {
        //     return res.status(500).json({
        //         success: false,
        //         message: 'Failed to upload cover image to S3'
        //     });
        // }


        // console.log('S3 upload response:', response);
        const newPrompt = await Prompt.create({
            userId: userFromDB._id,
            promptTitle,
            shortDescription: promptDescription,
            promptContent,
            // coverImage: response, Queues implementation
            aiTool,
            category,
            type: type || 'image'
        });
        // console.log(newPrompt._id,req.file.filename, req.file.mimetype,req.file.filePath)

        await pushToQueue(newPrompt._id, req.file.filename, req.file.mimetype, req.file.path);
        // console.log('file', req.file);

        // await newPrompt.save();

        return res.status(201).json({
            success: true,
            data: newPrompt
        });
    } catch (error) {
        console.error('Error uploading prompt:', error);
        return res.status(500).json({
            success: false,
            message: 'Server error'
        });
    }
    // finally{
    //     if (req.file?.path) {
    //         try {
    //             await unlink(req.file.path);
    //         } catch (cleanupError) {
    //             // File may already have been deleted
    //             if (cleanupError.code !== 'ENOENT') {
    //                 console.error('Failed to delete temporary file:', cleanupError);
    //             }
    //         }
    // }
    // }
};

const toggleSavePrompt = async (req, res) => {
    try {
        const { promptId } = req.params;
        const userId = req.user._id;

        if (!promptId) {
            return res.status(400).json({ success: false, message: 'Prompt ID is required' });
        }

        const prompt = await Prompt.findById(promptId);
        if (!prompt) {
            return res.status(404).json({ success: false, message: 'Prompt not found' });
        }
        if (!userId) {
            return res.status(401).json({ success: false, message: 'Unauthorized' });
        }

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        // Check if the prompt is already saved by the user
        const existingSavedPrompt = await SavedPrompt.findOne({ userId, promptId });
        if (existingSavedPrompt) {
            await SavedPrompt.deleteOne({ _id: existingSavedPrompt._id });
            return res.status(200).json({ success: true, message: 'Prompt unsaved successfully', isSaved: false });
        } else {
            const newSavedPrompt = new SavedPrompt({ userId, promptId });
            await newSavedPrompt.save();
            return res.status(201).json({ success: true, message: 'Prompt saved successfully', isSaved: true });
        }
    } catch (error) {
        console.error('Error toggling save prompt:', error);
        return res.status(500).json({ success: false, message: 'Server error' });
    }
};

const toggleLikePrompt = async (req, res) => {
    try {
        const { promptId } = req.params;
        const userId = req.user._id;

        if (!promptId) {
            return res.status(400).json({ success: false, message: 'Prompt ID is required' });
        }

        const prompt = await Prompt.findById(promptId);
        if (!prompt) {
            return res.status(404).json({ success: false, message: 'Prompt not found' });
        }
        if (!userId) {
            return res.status(401).json({ success: false, message: 'Unauthorized' });
        }

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        // Check if the prompt is already liked by the user
        const existingLike = await LikedPrompts.findOne({ userId, promptId });
        if (existingLike) {
            await LikedPrompts.deleteOne({ _id: existingLike._id });
            prompt.likes = Math.max(0, prompt.likes - 1);
            await prompt.save();
            return res.status(200).json({ success: true, message: 'Prompt unliked successfully', isLiked: false });
        } else {
            const newLike = new LikedPrompts({ userId, promptId });
            await newLike.save();
            prompt.likes += 1;
            await prompt.save();
            return res.status(201).json({ success: true, message: 'Prompt liked successfully', isLiked: true });
        }
    } catch (error) {
        console.error('Error toggling like prompt:', error);
        return res.status(500).json({ success: false, message: 'Server error' });
    }
};

const getSavedPrompts = async (req, res) => {
    try {
        const userId = req.user._id;

        if (!userId) {
            return res.status(401).json({ success: false, message: 'Unauthorized' });
        }

        const savedPrompts = await SavedPrompt.find({ userId }).populate('promptId');

        return res.status(200).json({ success: true, data: savedPrompts });
    } catch (error) {
        console.error('Error fetching saved prompts:', error);
        return res.status(500).json({ success: false, message: 'Server error' });
    }
};

const getPromptsForInfiniteScroll = async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 10;
        const cursor = req.query.cursor;
        const { category, aiTool, sort } = req.query;

        let query = {};
        if (cursor) query.createdAt = { $lt: new Date(cursor) };
        if (category) query.category = category;
        if (aiTool) query.aiTool = aiTool;

        const sortOrder = sort === 'popular' ? { likes: -1, createdAt: -1 } : { createdAt: -1 };

        const prompts = await Prompt.find(query)
            .done()
            .sort(sortOrder)
            .limit(limit + 1);

        let hasMore = false;
        if (prompts.length > limit) {
            hasMore = true;
            prompts.pop();
        }

        const nextCursor = prompts.length > 0 ? prompts[prompts.length - 1].createdAt : null;

        return res.status(200).json({
            success: true,
            prompts,
            pagination: { nextCursor, hasMore }
        });

    } catch (error) {
        return res.status(500).json({ message: "Server error", error: error.message });
    }
};

const getImagesPromptsForInfiniteScroll = async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 10;
        const cursor = req.query.cursor;
        const { category, aiTool, sort } = req.query;

        let query = { type: 'image' };
        if (cursor) query.createdAt = { $lt: new Date(cursor) };
        if (category) query.category = category;
        if (aiTool) query.aiTool = aiTool;

        const sortOrder = sort === 'popular' ? { likes: -1, createdAt: -1 } : { createdAt: -1 };

        const prompts = await Prompt.find(query)
            .done()
            .sort(sortOrder)
            .limit(limit + 1);

        let hasMore = false;
        if (prompts.length > limit) {
            hasMore = true;
            prompts.pop();
        }

        const nextCursor = prompts.length > 0 ? prompts[prompts.length - 1].createdAt : null;

        return res.status(200).json({
            success: true,
            prompts,
            pagination: { nextCursor, hasMore }
        });

    } catch (error) {
        return res.status(500).json({ message: "Server error", error: error.message });
    }
};
const getVideosPromptsForInfiniteScroll = async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 10;
        const cursor = req.query.cursor;
        const { category, aiTool, sort } = req.query;

        let query = { type: 'video' };
        if (cursor) query.createdAt = { $lt: new Date(cursor) };
        if (category) query.category = category;
        if (aiTool) query.aiTool = aiTool;

        const sortOrder = sort === 'popular' ? { likes: -1, createdAt: -1 } : { createdAt: -1 };

        const prompts = await Prompt.find(query)
            .done()
            .sort(sortOrder)
            .limit(limit + 1);

        let hasMore = false;
        if (prompts.length > limit) {
            hasMore = true;
            prompts.pop();
        }

        const nextCursor = prompts.length > 0 ? prompts[prompts.length - 1].createdAt : null;

        return res.status(200).json({
            success: true,
            prompts,
            pagination: { nextCursor, hasMore }
        });

    } catch (error) {
        return res.status(500).json({ message: "Server error", error: error.message });
    }
};

const getPromptsByUserId = async (req, res) => {
    try {
        const userId = req.params.userId;

        if (!userId) {
            return res.status(400).json({ success: false, message: 'User ID is required' });
        }

        const prompts = await Prompt.find({ userId }).sort({ createdAt: -1 });

        return res.status(200).json({ success: true, data: prompts });
    } catch (error) {
        console.error('Error fetching prompts by user ID:', error);
        return res.status(500).json({ success: false, message: 'Server error' });
    }
};

const getPromptById = async (req, res) => {
    try {
        const promptId = req.params.promptId;

        if (!promptId) {
            return res.status(400).json({ success: false, message: 'Prompt ID is required' });
        }

        const prompt = await Prompt.findById(promptId).populate('userId', 'fullName email');

        if (!prompt) {
            return res.status(404).json({ success: false, message: 'Prompt not found' });
        }

        // Check if the current logged-in user has liked/saved this prompt
        let isLiked = false;
        let isSaved = false;

        if (req.user) {
            const userId = req.user._id;
            const [likeRecord, saveRecord] = await Promise.all([
                LikedPrompts.findOne({ userId, promptId }),
                SavedPrompt.findOne({ userId, promptId })
            ]);
            isLiked = !!likeRecord;
            isSaved = !!saveRecord;
        }

        return res.status(200).json({ success: true, data: prompt, isLiked, isSaved });
    } catch (error) {
        console.error('Error fetching prompt by ID:', error);
        return res.status(500).json({ success: false, message: 'Server error' });
    }
};

const getPromptByQuery = async (req, res) => {
    try {
        const { query } = req.query;

        if (!query) {
            return res.status(400).json({ success: false, message: 'Query parameter is required' });
        }

        const prompts = await Prompt.find({
            $or: [
                { promptTitle: { $regex: query, $options: 'i' } },
                { promptDescription: { $regex: query, $options: 'i' } },
                { promptContent: { $regex: query, $options: 'i' } },
                { aiTool: { $regex: query, $options: 'i' } },
                { category: { $regex: query, $options: 'i' } }
            ]
        }).done().sort({ createdAt: -1 });

        return res.status(200).json({ success: true, data: prompts });
    } catch (error) {
        console.error('Error fetching prompts by query:', error);
        return res.status(500).json({ success: false, message: 'Server error' + error.message });
    }
};

const updatePrompt = async (req, res) => {
    try {
        const { promptId } = req.params;
        const { promptTitle, promptDescription, promptContent, aiTool, category, type } = req.body;
        const userId = req.user._id;
        if (!promptId) {
            return res.status(400).json({ success: false, message: 'Prompt ID is required' });
        }

        const prompt = await Prompt.findById(promptId);
        if (!prompt) {
            return res.status(404).json({ success: false, message: 'Prompt not found' });
        }

        if (prompt.userId.toString() !== userId.toString()) {
            return res.status(403).json({ success: false, message: 'You are not authorized to update this prompt' });
        }
        // Update the prompt fields if they are provided in the request body
        if (promptTitle) prompt.promptTitle = promptTitle;
        if (promptDescription) prompt.shortDescription = promptDescription;
        if (promptContent) prompt.promptContent = promptContent;
        if (aiTool) prompt.aiTool = aiTool;
        if (category) prompt.category = category;
        if (type) prompt.type = type;

        await prompt.save();
        return res.status(200).json({ success: true, message: 'Prompt updated successfully', data: prompt });
    } catch (error) {
        console.error('Error updating prompt:', error);
        return res.status(500).json({ success: false, message: 'Server error' });
    }
}

const deletePrompt = async (req, res) => {
    try {
        const { promptId } = req.params;
        const userId = req.user._id;
        if (!promptId) {
            return res.status(400).json({ success: false, message: 'Prompt ID is required' });
        }

        if (!userId) {
            return res.status(401).json({ success: false, message: 'Unauthorized' });
        }

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' });
        }

        const prompt = await Prompt.findById(promptId);


        if (!prompt) {
            return res.status(404).json({ success: false, message: 'Prompt not found' });
        }

        if (prompt.userId.toString() !== userId.toString()) {
            return res.status(403).json({ success: false, message: 'You are not authorized to delete this prompt' });
        }

        await Prompt.deleteOne({ _id: promptId });
        return res.status(200).json({ success: true, message: 'Prompt deleted successfully' });
    } catch (error) {
        console.error('Error deleting prompt:', error);
        return res.status(500).json({ success: false, message: 'Server error' });
    }
};

const getMostLikedPrompts = async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 10;

        const prompts = await Prompt.find({}).done()
            .sort({ likes: -1, createdAt: -1 }) // Sort by highest likes, then newest if tied
            .limit(limit);

        return res.status(200).json({
            success: true,
            count: prompts.length,
            data: prompts,
        });
    } catch (error) {
        console.error('Error fetching most liked prompts:', error);
        return res.status(500).json({ success: false, message: 'Server error: ' + error.message });
    }
};

// 2. Most Copied Prompts Controller
const getMostCopiedPrompts = async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 10;

        const prompts = await Prompt.find({})
            .done()
            .sort({ copies: -1, createdAt: -1 }) // Sort by highest copies, then newest if tied
            .limit(limit);

        return res.status(200).json({
            success: true,
            count: prompts.length,
            data: prompts,
        });
    } catch (error) {
        console.error('Error fetching most copied prompts:', error);
        return res.status(500).json({ success: false, message: 'Server error: ' + error.message });
    }
};

// 3. Most Saved Prompts Controller 
// (Make sure to add a `saves: { type: Number, default: 0 }` field to your prompt schema if using this)
const getMostSavedPrompts = async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 10;

        const prompts = await Prompt.find({})
            .done()
            .sort({ saves: -1, createdAt: -1 }) // Sort by highest saves, then newest if tied
            .limit(limit);

        return res.status(200).json({
            success: true,
            count: prompts.length,
            data: prompts,
        });
    } catch (error) {
        console.error('Error fetching most saved prompts:', error);
        return res.status(500).json({ success: false, message: 'Server error: ' + error.message });
    }
};


const getRelatedPrompts = async (req, res) => {
    try {
        const { id } = req.params; // The current prompt's ID
        const limit = parseInt(req.query.limit) || 4; // Number of related prompts to return

        // 1. Find the current prompt to get its category and aiTool
        const currentPrompt = await Prompt.findById(id);
        if (!currentPrompt) {
            return res.status(404).json({ success: false, message: 'Prompt not found' });
        }

        // 2. Query for related prompts
        const relatedPrompts = await Prompt.find({
            _id: { $ne: currentPrompt._id }, // Exclude the current prompt
            $or: [
                { category: currentPrompt.category }, // Match the same category (primary match)
                { aiTool: currentPrompt.aiTool }      // Or match the same AI tool (secondary match)
            ]
        })  .done()
            .sort({ likes: -1, createdAt: -1 }) // Prioritize most liked or newest matches first
            .limit(limit);

        res.status(200).json({
            success: true,
            count: relatedPrompts.length,
            data: relatedPrompts
        });

    } catch (error) {
        console.error('Error fetching related prompts:', error);
        res.status(500).json({ success: false, message: 'Server error: ' + error.message });
    }
};



export {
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
    getMostSavedPrompts,
    getMostLikedPrompts,
    getRelatedPrompts,
};