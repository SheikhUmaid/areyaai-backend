import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { v2 as cloudinary } from "cloudinary";
import sharp from "sharp";
import Prompt from "../models/prompt.model.js";
import User from "../models/user.model.js";
import jwt from "jsonwebtoken";

const origin = "https://areyaai.netlify.app";
let db, server, url;
before(async () => {
    Object.assign(process.env, {
        NODE_ENV: "production", JWT_SECRET: "test-only", SESSION_SECRET: "test-session",
        FRONTEND_URL: origin, FACEBOOK_APP_ID: "", GOOGLE_CLIENT_ID: "test-id",
        GOOGLE_CLIENT_SECRET: "test-secret"
    });
    db = await MongoMemoryServer.create();
    await mongoose.connect(db.getUri());
    const { default: app } = await import("../app.js");
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    url = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
    server?.close();
    await mongoose.disconnect();
    await db?.stop();
});

async function request(path, status, method = "GET", data, cookie = "") {
    const headers = { origin, cookie };
    const form = data instanceof FormData;
    if (data && !form) headers["Content-Type"] = "application/json";
    const res = await fetch(url + path, { method, headers, body: form ? data : JSON.stringify(data) });
    const body = await res.json();
    assert.equal(res.status, status, path + " " + body.message);
    return { ...body, cookie: res.headers.get("set-cookie")?.split(";")[0] };
}

async function account(name) {
    const input = { fullName: name, email: name + "@example.com", password: "Testing-123" };
    const created = await request("/api/users/register", 201, "POST", input);
    assert.equal(created.user.password, undefined);
    const login = await request("/api/users/login", 200, "POST", { ...input, email: input.email.toLowerCase() });
    assert.ok(login.cookie.startsWith("token="));
    assert.equal(login.user.accessToken, undefined);
    return login;
}

test("readiness, credentialed CORS, Google redirect and disabled Facebook", async () => {
    assert.ok((await request("/health", 200)).ready);
    const res = await fetch(url, { headers: { origin } });
    assert.equal(res.headers.get("access-control-allow-origin"), origin);
    assert.equal(res.headers.get("access-control-allow-credentials"), "true");
    const blocked = await fetch(url, { method: "POST", headers: { origin: origin + ".invalid" } });
    assert.equal(blocked.status, 403);
    const disabled = await fetch(url + "/facebook", { redirect: "manual" });
    assert.equal(disabled.headers.get("location"), origin + "/login?error=facebook_unavailable");
    const google = await fetch(url + "/google", { redirect: "manual", headers: { "x-forwarded-proto": "https" } });
    assert.equal(google.status, 302);
    assert.match(google.headers.get("set-cookie"), /Secure/);
    assert.ok(new URL(google.headers.get("location")).searchParams.get("state"));
});

test("account validation and logout revoke access", async () => {
    await request("/api/users/register", 400, "POST", {});
    const { cookie } = await account("Member");
    const profile = await request("/current-user", 200, "GET", undefined, cookie);
    assert.equal(profile.user.accessToken, undefined);
    await request("/api/users/logout", 200, "POST", undefined, cookie);
    await request("/api/users/profile", 401, "GET", undefined, cookie);
});

test("a password reset link can only be consumed once", async () => {
    const { user, cookie } = await account("Reset");
    const record = await User.findById(user._id).select("+password");
    const token = jwt.sign({ id: user._id, purpose: "password-reset" }, "test-only:reset:" + record.password);
    const path = "/api/users/resetPassword?id=" + user._id + "&token=" + token;
    const body = { newPassword: "Changed-123" };
    await request(path, 200, "POST", body);
    await request(path, 400, "POST", body);
    await request("/api/users/profile", 401, "GET", undefined, cookie);
});

const fields = { promptTitle: "Sun", promptContent: "Sunrise", category: "Nature", aiTool: "ChatGPT" };
test("popular pagination respects scores and tied timestamps", async () => {
    const userId = new mongoose.Types.ObjectId();
    const docs = await Prompt.create([9, 3, 3].map(likes => ({
        ...fields, likes, userId, isDone: true, type: "image", category: "Ties",
        createdAt: new Date(likes === 9 ? 1000 : 2000)
    })));
    const seen = new Set();
    let cursor = "";
    for (const likes of [9, 3, 3]) {
        const page = await request("/api/prompts/scroll-images?category=Ties&sort=popular&limit=1&cursor=" + encodeURIComponent(cursor), 200);
        assert.equal(page.prompts[0].likes, likes);
        seen.add(page.prompts[0]._id);
        cursor = page.pagination.nextCursor;
    }
    assert.deepEqual(seen, new Set(docs.map(doc => doc.id)));
    await request("/api/prompts/scroll?cursor=invalid", 400);
    await request("/api/prompts/prompt/bad-id", 400);
});

test("publish, search, ownership, reactions, saved rankings and deletion", async t => {
    const { cookie } = await account("Author");
    const other = await account("Reader");
    const media = await sharp({ create: { width: 2, height: 2, channels: 3, background: "red" } }).png().toBuffer();
    const upload = t.mock.method(cloudinary.uploader, "upload", async () => ({ secure_url: "https://example.com/cover.webp" }));
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    form.set("promptDescription", "Find [this]");
    form.set("image", new Blob([media], { type: "image/png" }), "sample.png");
    const failed = new FormData();
    for (const [key, value] of Object.entries(fields)) failed.set(key, value);
    failed.set("image", new Blob(["invalid"], { type: "image/png" }), "broken.png");
    await request("/api/prompts/upload", 415, "POST", failed, cookie);
    upload.mock.mockImplementationOnce(async () => { throw new Error("provider offline"); });
    await request("/api/prompts/upload", 502, "POST", form, cookie);
    assert.equal(await Prompt.countDocuments({ userId: (await request("/current-user", 200, "GET", undefined, cookie)).user._id }), 0);
    upload.mock.resetCalls();
    const { data } = await request("/api/prompts/upload", 201, "POST", form, cookie);
    assert.equal(data.isDone, true);
    const path = "/api/prompts/prompt/" + data._id;
    await request(path, 403, "PUT", fields, other.cookie);
    await request(path, 200, "PUT", form, cookie);
    assert.equal(upload.mock.callCount(), 2);
    const results = await request("/api/prompts/search?query=%5Bthis%5D", 200);
    assert.equal(results.data.length, 1);
    for (const action of ["like", "save"]) {
        await request("/api/prompts/toggle-" + action + "/" + data._id, 201, "POST", undefined, other.cookie);
    }
    const detail = await request(path, 200, "GET", undefined, other.cookie);
    assert.ok(detail.isLiked && detail.isSaved);
    assert.equal(detail.data.userId.email, undefined);
    assert.equal((await request(path, 200)).isLiked, false);
    assert.equal((await request("/api/prompts/trending/saved", 200)).data[0]._id, data._id);
    await request(path, 200, "DELETE", undefined, cookie);
    assert.deepEqual((await request("/api/prompts/saved", 200, "GET", undefined, other.cookie)).data, []);
});
