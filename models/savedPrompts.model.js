import mongoose from "mongoose";





const savedPromptSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    promptId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Prompt',
        required: true
    },
  
},{
    timestamps: true
}
);

savedPromptSchema.index({ promptId: 1 });
savedPromptSchema.index({ userId: 1, promptId: 1 }, { unique: true });

export default mongoose.model("SavedPrompt", savedPromptSchema);

export { savedPromptSchema };
