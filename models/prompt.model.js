import mongoose from 'mongoose';

const promptSchema = new mongoose.Schema({

    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    
    // --- Basic Information ---
    promptTitle: {
        type: String,
        required: [true, 'Prompt title is required'],
        trim: true,
    },
    shortDescription: {
        type: String,
        trim: true,
        // No asterisk in UI, so required is false by default
    },

    mediaWidth: Number,
    mediaHeight: Number,
    mediaKind: { type: String, enum: ["image", "video"] },
    // --- Cover Image ---
    coverImage: {
        type: String, 
        default:"not ready yet"
        // This will store the URL string of the uploaded image (from S3, Cloudinary, etc.)
    },

    // --- Prompt Content ---
    promptContent: {
        type: String,
        required: [true, 'Prompt content is required'],
        trim: true,
    },
    aiTool: {
        type: String,
        required: [true, 'AI tool selection is required'],
        enum: {
            values: ['ChatGPT', 'Gemini', 'Claude', 'Midjourney', 'Perplexity', 'GitHub Copilot'],
            message: '{VALUE} is not a supported AI tool'
        }
    },

    type:{
        type:String,
        enum:{
            values:["video", "image"],
            message: 'value must be video or image'
        }
    },

    likes: {
        type: Number,
        default: 0
    },

    copies: {
        type: Number,
        default: 0
    },

    isDone:{
        type:Boolean,
        default:false
    },

    // Legacy records awaiting recovery from local storage.
    pendingUpload: {
        type: {
            filePath: String,
            fileType: String,
        },
        select: false,
    },
    category: {
        type: String,
        required: [true, 'Category is required'],
        trim: true,
    },
}, 
{
    // Automatically adds createdAt and updatedAt timestamps
    timestamps: true 
});
promptSchema.index({ isDone: 1, createdAt: -1, _id: -1 });
promptSchema.index({ isDone: 1, type: 1, createdAt: -1, _id: -1 });
promptSchema.index({ isDone: 1, likes: -1, createdAt: -1, _id: -1 });
promptSchema.index({ userId: 1, createdAt: -1 });
promptSchema.query.done = function () {
    return this.where({ isDone: true });
};
const Prompt =  mongoose.model('Prompt', promptSchema);

export default Prompt;
