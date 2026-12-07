import mongoose from 'mongoose';

const likedPromptSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
    },
    promptId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Prompt',
        required: true,
    }
}, { timestamps: true });

// Ensure a user can only like a specific prompt once
likedPromptSchema.index({ userId: 1, promptId: 1 }, { unique: true });

const LikedPrompts = mongoose.model('LikedPrompts', likedPromptSchema);

export default LikedPrompts;