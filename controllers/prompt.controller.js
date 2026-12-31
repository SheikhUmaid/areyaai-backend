import { readTicket, verifiedAsset } from "../services/directUpload.js";
import Prompt from "../models/prompt.model.js";
import SavedPrompt from "../models/savedPrompts.model.js";
import LikedPrompts from "../models/likedPrompts.model.js";
import { discard, uploadCover } from "../services/uploadQueue.js";

const missing = res => res.status(404).json({ success: false, message: "Prompt not found" });
const invalid = res => res.status(400).json({ success: false, message: "Invalid prompt data" });
const limitFor = (req, fallback = 10) => Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || fallback));

async function savePrompt(req, res, creating) {
    try {
        const ticket = creating && req.body?.ticket ? readTicket(req.body.ticket, req.user.id) : null;
        if (creating && req.body?.ticket && (!ticket || req.file)) return invalid(res);
        if (ticket) {
            // A retry after a lost response must not create a second post.
            const existing = await Prompt.findOne({ _id: ticket.id, userId: req.user._id });
            if (existing) return res.json({ success: true, data: existing });
        }
        const prompt = creating ? new Prompt({ _id: ticket?.id, userId: req.user._id }) : await Prompt.findById(req.params.promptId);
        if (!prompt) return missing(res);
        if (!prompt.userId.equals(req.user._id)) return res.status(403).json({ message: "Only the author can edit this prompt" });
        if (creating && !req.file && !ticket) return res.status(400).json({ message: "Cover media is required" });
        const body = req.body ?? {};
        for (const key of ["promptTitle", "promptContent", "aiTool", "category", "type", "shortDescription"]) {
            const value = key === "shortDescription" ? body.promptDescription ?? body.shortDescription : body[key];
            if (value === undefined) continue;
            if (typeof value !== "string") return invalid(res);
            prompt[key] = value;
        }
        if (ticket) prompt.mediaKind = ticket.kind;
        if (req.file) prompt.mediaKind = req.file.mimetype.startsWith("video/") ? "video" : "image";
        if (prompt.mediaKind === "video") prompt.type = "video";
        prompt.type ??= "image";
        await prompt.validate();
        if (ticket) {
            const asset = await verifiedAsset(ticket);
            prompt.coverImage = asset.secure_url;
            prompt.mediaWidth = asset.width;
            prompt.mediaHeight = asset.height;
            prompt.isDone = true;
        } else if (req.file) {
            prompt.mediaWidth = prompt.mediaHeight = undefined;
            prompt.coverImage = await uploadCover(req.file);
            prompt.isDone = true;
            prompt.pendingUpload = undefined;
        }
        await prompt.save();
        res.status(creating ? 201 : 200).json({ success: true, data: prompt });
    } finally {
        await discard(req.file?.path);
    }
}
export const uploadPrompt = (req, res) => savePrompt(req, res, true);
export const updatePrompt = (req, res) => savePrompt(req, res, false);

export async function deletePrompt(req, res) {
    const { promptId } = req.params;
    const prompt = await Prompt.findById(promptId);
    if (!prompt) return missing(res);
    if (!prompt.userId.equals(req.user._id)) return res.status(403).json({ message: "Only the author can delete this prompt" });
    await Prompt.deleteOne({ _id: promptId });
    await Promise.all([SavedPrompt.deleteMany({ promptId }), LikedPrompts.deleteMany({ promptId })]);
    res.json({ success: true, message: "Prompt deleted successfully" });
}

function toggle(Model, flag) {
    return async (req, res) => {
        const { promptId } = req.params;
        if (!await Prompt.exists({ _id: promptId, isDone: true })) return missing(res);
        const filter = { userId: req.user._id, promptId };
        const removed = await Model.findOneAndDelete(filter);
        if (!removed) await Model.create(filter);
        if (Model === LikedPrompts) {
            const where = removed ? { _id: promptId, likes: { $gt: 0 } } : { _id: promptId };
            await Prompt.updateOne(where, { $inc: { likes: removed ? -1 : 1 } });
        }
        res.status(removed ? 200 : 201).json({ success: true, [flag]: !removed });
    };
}
export const toggleSavePrompt = toggle(SavedPrompt, "isSaved");
export const toggleLikePrompt = toggle(LikedPrompts, "isLiked");

export async function getSavedPrompts(req, res) {
    if (req.query.ids === "1") {
        const data = await SavedPrompt.find({ userId: req.user._id }).select("promptId -_id").lean();
        return res.json({ success: true, data });
    }
    const saved = await SavedPrompt.find({ userId: req.user._id }).sort({ createdAt: -1 })
        .populate({ path: "promptId", match: { isDone: true } });
    res.json({ success: true, data: saved.filter(item => item.promptId) });
}

function scroll(type) {
    return async (req, res) => {
        const { category, aiTool, cursor, sort } = req.query;
        const limit = limitFor(req);
        const popular = sort === "popular";
        const query = type ? { type } : {};
        if (category) query.category = category;
        if (aiTool) query.aiTool = aiTool;
        if (cursor) {
            // Also accept the original timestamp-only cursors during rollout.
            const [date, id, score] = cursor.split("|");
            const createdAt = new Date(date);
            if (!Number.isFinite(createdAt.getTime())) return invalid(res);
            query.$or = [{ createdAt: { $lt: createdAt } }];
            if (id) {
                if (!/^[a-f0-9]{24}$/i.test(id) || !Number.isSafeInteger(Number(score))) return invalid(res);
                query.$or.push({ createdAt, _id: { $lt: id } });
                if (popular) {
                    const likes = Number(score);
                    query.$or = [{ likes: { $lt: likes } }, { likes, $or: query.$or }];
                }
            }
        }
        const order = popular ? { likes: -1, createdAt: -1, _id: -1 } : { createdAt: -1, _id: -1 };
        const prompts = await Prompt.find(query).done().sort(order).limit(limit + 1)
            .select("promptTitle coverImage mediaKind mediaWidth mediaHeight type aiTool likes createdAt updatedAt isDone category")
            .lean();
        const hasMore = prompts.length > limit;
        if (hasMore) prompts.pop();
        const last = prompts.at(-1);
        const nextCursor = last ? [last.createdAt.toISOString(), last._id, last.likes ?? 0].join("|") : null;
        res.set("Cache-Control", "public, max-age=0, must-revalidate");
        res.set("Netlify-CDN-Cache-Control", "public, s-maxage=30, stale-while-revalidate=300");
        res.json({ success: true, prompts, pagination: { nextCursor, hasMore } });
    };
}
export const getPromptsForInfiniteScroll = scroll();
export const getImagesPromptsForInfiniteScroll = scroll("image");
export const getVideosPromptsForInfiniteScroll = scroll("video");

export async function getPromptsByUserId(req, res) {
    const { userId } = req.params;
    const query = Prompt.find({ userId });
    if (!req.user._id.equals(userId)) query.done();
    res.json({ success: true, data: await query.sort({ createdAt: -1 }) });
}

export async function getPromptById(req, res) {
    const { promptId } = req.params;
    const data = await Prompt.findById(promptId).populate("userId", "fullName");
    if (!data || (!data.isDone && !req.user?._id.equals(data.userId?._id))) return missing(res);
    const filter = { promptId, userId: req.user?._id };
    const [like, save] = req.user ? await Promise.all([LikedPrompts.exists(filter), SavedPrompt.exists(filter)]) : [];
    res.json({ success: true, data, isLiked: !!like, isSaved: !!save });
}

export async function getPromptByQuery(req, res) {
    const term = req.query.query?.trim();
    if (!term || term.length > 150) return invalid(res);
    const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), "i");
    const fields = ["promptTitle", "shortDescription", "promptContent", "aiTool", "category"];
    const data = await Prompt.find({ $or: fields.map(field => ({ [field]: pattern })) })
        .done().sort({ createdAt: -1 }).limit(limitFor(req, 100));
    res.json({ success: true, data });
}

function ranking(field) {
    return async (req, res) => {
        const data = await Prompt.find().done().sort({ [field]: -1, createdAt: -1 }).limit(limitFor(req));
        res.json({ success: true, count: data.length, data });
    };
}
export const getMostLikedPrompts = ranking("likes");
export const getMostCopiedPrompts = ranking("copies");

export async function getMostSavedPrompts(req, res) {
    const data = await Prompt.aggregate([
        { $match: { isDone: true } },
        { $lookup: { from: SavedPrompt.collection.name, localField: "_id", foreignField: "promptId",
            pipeline: [{ $count: "total" }], as: "records" } },
        { $set: { saves: { $ifNull: [{ $first: "$records.total" }, 0] } } },
        { $unset: ["records", "pendingUpload"] },
        { $sort: { saves: -1, createdAt: -1 } },
        { $limit: limitFor(req) }
    ]);
    res.json({ success: true, count: data.length, data });
}

export async function getRelatedPrompts(req, res) {
    const current = await Prompt.findById(req.params.id).done();
    if (!current) return missing(res);
    const data = await Prompt.find({
        _id: { $ne: current._id },
        $or: [{ category: current.category }, { aiTool: current.aiTool }]
    }).done().sort({ likes: -1, createdAt: -1 }).limit(limitFor(req, 4));
    res.json({ success: true, count: data.length, data });
}
