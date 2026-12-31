import passport from "passport";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { v2 as cloudinary } from "cloudinary";
import sharp from "sharp";
import Prompt from "../models/prompt.model.js";
import User from "../models/user.model.js";
import { SMTPServer } from "smtp-server";
import nodemailer from "nodemailer";
import { text } from "node:stream/consumers";

const origin = "https://areyaai.netlify.app";
const render = "https://areyaai-backend.onrender.com";
let db, server, url;
const inbox = [];
const smtp = new SMTPServer({
    logger: false,
    disableReverseLookup: true,
    onAuth(auth, session, done) {
        if (!session.secure || auth.username !== "test" || auth.password !== "local-only") {
            return done(new Error("Expected authenticated STARTTLS"));
        }
        done(null, { user: auth.username });
    },
    onData(stream, session, done) {
        text(stream).then(message => {
            inbox.push({ envelope: session.envelope, message });
            done();
        }, done);
    }
});
before(async t => {
    smtp.listen(0, "127.0.0.1");
    await once(smtp.server, "listening");
    Object.assign(process.env, {
        RESEND_API_KEY: "", SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.server.address().port),
        SMTP_USER: "test", SMTP_PASS: "local-only", MAIL_FROM: "Areyaai <sender@example.org>",
        NODE_ENV: "production", JWT_SECRET: "test-only", SESSION_SECRET: "test-session",
        FRONTEND_URL: origin, RENDER_EXTERNAL_URL: render, FACEBOOK_APP_ID: "test-facebook", FACEBOOK_APP_SECRET: "test-secret", GOOGLE_CLIENT_ID: "test-id",
        GOOGLE_CLIENT_SECRET: "test-secret"
    });
    db = await MongoMemoryServer.create();
    await mongoose.connect(db.getUri());
    // Only the loopback server uses smtp-server's self-signed fixture certificate.
    const createTransport = nodemailer.createTransport;
    t.mock.method(nodemailer, "createTransport", options => {
        assert.equal(options.host, "127.0.0.1");
        assert.equal(options.port, smtp.server.address().port);
        return createTransport({ ...options, tls: { rejectUnauthorized: false } });
    });
    const { default: app } = await import("../app.js");
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    url = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
    smtp.close();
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
    await request("/api/users/verification-code", 202, "POST", { email: input.email });
    const delivery = inbox.pop();
    assert.match(delivery.message, /Subject: Verify your Areyaai email/);
    const code = delivery.message.replace(/=\r?\n/g, "").match(/code is (\d{6})/)[1];
    const created = await request("/api/users/register", 201, "POST", { ...input, code });
    const session = await request("/api/users/profile", 200, "GET", undefined, created.cookie);
    assert.equal(session.user._id, created.user._id);
    assert.equal(created.user.password, undefined);
    assert.ok(created.cookie.startsWith("token="));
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
    const { enabledProviders } = await import("../services/oauth.passport.js");
    enabledProviders.delete("facebook");
    const disabled = await fetch(url + "/facebook", { redirect: "manual" });
    enabledProviders.add("facebook");
    assert.equal(disabled.headers.get("location"), origin + "/login?error=facebook_unavailable");
    const google = await fetch(url + "/google", { redirect: "manual", headers: { "x-forwarded-proto": "https" } });
    assert.equal(google.status, 302);
    assert.match(google.headers.get("set-cookie"), /Secure/);
    assert.ok(new URL(google.headers.get("location")).searchParams.get("state"));
});

test("Facebook and Google callbacks, identity conflicts and provider failures", async t => {
    const headers = { "x-forwarded-proto": "https" };
    const options = { headers, redirect: "manual" };
    const location = res => res.headers.get("location");
    const failed = (res, code) => {
        assert.equal(location(res), origin + "/login?error=" + code);
        assert.doesNotMatch(res.headers.get("set-cookie") ?? "", /token=/);
    };
    let profile;
    let failExchange = false;
    for (const provider of ["facebook", "google"]) {
        // Keep Passport's redirect, session state validation and verification callback.
        // Replace only the two network calls made to each identity provider.
        const strategy = passport._strategy(provider);
        t.mock.method(strategy._oauth2, "getOAuthAccessToken", (code, params, done) => {
            if (provider === "google") assert.equal(params.redirect_uri, render + "/auth/google/callback");
            if (failExchange) return done(new Error("Test provider offline"));
            done(null, "provider-token", null, {});
        });
        t.mock.method(strategy, "userProfile", (token, done) => done(null, profile));
    }
    async function signIn(provider, stateOverride) {
        const start = await fetch(url + "/" + provider, options);
        const auth = new URL(location(start));
        const callback = "/auth/" + provider + "/callback";
        assert.equal(auth.searchParams.get("redirect_uri"), (provider === "google" ? render : origin) + callback);
        assert.match(auth.searchParams.get("scope"), /email/);
        const cookie = start.headers.get("set-cookie").split(";")[0];
        const query = new URLSearchParams({ code: "test", state: stateOverride ?? auth.searchParams.get("state") });
        let path = callback + "?" + query;
        if (provider === "google") {
            // The Render callback does not receive the Netlify session cookie.
            const relay = await fetch(url + path, options);
            assert.equal(relay.status, 302);
            assert.equal(relay.headers.get("cache-control"), "no-store");
            assert.equal(location(relay), origin + "/auth/google/complete?" + query);
            path = location(relay).slice(origin.length);
        }
        return fetch(url + path, {
            redirect: "manual", headers: { ...headers, cookie }
        });
    }
    const callback = url + "/auth/facebook/callback";
    failed(await fetch(callback + "?error=access_denied", options), "facebook_cancelled");
    failed(await fetch(callback, options), "session_expired");
    failed(await signIn("facebook", "expired"), "session_expired");
    profile = { id: "fb-1", displayName: "Ada" };
    failed(await signIn("facebook"), "no_email");
    profile.emails = [{ value: "Ada@example.com" }];
    const success = await signIn("facebook");
    assert.equal(location(success), origin + "/explore");
    const cookie = success.headers.get("set-cookie").split(";")[0];
    const { user } = await request("/api/users/profile", 200, "GET", undefined, cookie);
    assert.equal(user.email, "ada@example.com");
    assert.equal(user.facebookId, undefined);
    assert.equal(await User.countDocuments({ facebookId: "fb-1" }), 1);
    profile = { id: "fb-1" };
    assert.equal(location(await signIn("facebook")), origin + "/explore");
    profile = { id: "fb-2", emails: [{ value: "ada@example.com" }] };
    failed(await signIn("facebook"), "account_exists");
    await account("PasswordOnly");
    profile.emails = [{ value: "PASSWORDONLY@example.com" }];
    failed(await signIn("facebook"), "account_exists");
    assert.equal((await User.byEmail("passwordonly@example.com")).facebookId, undefined);
    profile = { id: "g-1", emails: [{ value: "ada@example.com" }], _json: { email_verified: false } };
    failed(await signIn("google", "incorrect"), "session_expired");
    failed(await signIn("google"), "email_unverified");
    profile._json.email_verified = true;
    failed(await signIn("google"), "account_exists");
    profile.emails = [{ value: "google@example.com" }];
    const google = await signIn("google");
    assert.equal(location(google), origin + "/explore");
    const googleCookie = google.headers.get("set-cookie").split(";")[0];
    const session = await request("/api/users/profile", 200, "GET", undefined, googleCookie);
    assert.equal(session.user.email, "google@example.com");
    failed(await signIn("facebook"), "account_exists");
    failExchange = true;
    failed(await signIn("facebook"), "facebook");
});

test("account validation and logout revoke access", async () => {
    await request("/api/users/register", 400, "POST", {});
    const form = { email: "Member@example.com", fullName: "Member", password: "Testing-123" };
    await request("/api/users/verification-code", 400, "POST", { email: "bad@bad..com" });
    await request("/api/users/register", 400, "POST", form);
    assert.equal(await User.byEmail(form.email), null);
    const { cookie } = await account("Member");
    await request("/api/users/profile", 400, "PUT", { email: "new@example.com" }, cookie);
    const { default: Verification } = await import("../models/verification.model.js");
    assert.equal(await Verification.countDocuments({ email: form.email.toLowerCase() }), 0);
    const profile = await request("/current-user", 200, "GET", undefined, cookie);
    assert.equal(profile.user.accessToken, undefined);
    await request("/api/users/logout", 200, "POST", undefined, cookie);
    await request("/api/users/profile", 401, "GET", undefined, cookie);
});

test("SMTP delivers a single-use reset link and confirms the password change", async t => {
    const { verifySmtp } = await import("../services/email.service.js");
    await verifySmtp();
    assert.equal(inbox.length, 0);
    const { user, cookie } = await account("Reset");
    const generate = email => request("/api/users/generateResetLink", 200, "POST", { email });
    const unknown = await generate("unknown@example.com");
    assert.deepEqual(await generate(user.email), unknown);
    assert.deepEqual(await generate(user.email.toUpperCase()), unknown);
    await t.waitFor(() => assert.equal(inbox.length, 1));
    const { envelope, message } = inbox[0];
    assert.equal(envelope.mailFrom.address, "sender@example.org");
    assert.deepEqual(envelope.rcptTo.map(r => r.address), [user.email]);
    assert.match(message, /Subject: Reset your Areyaai password/);
    assert.match(message, /text\/html/);
    assert.match(message, /15 minutes/);
    // Join quoted-printable soft line breaks in the plain text part.
    const plain = message.replace(/=\r?\n/g, "").replaceAll("=3D", "=");
    const link = new URL(plain.match(/https:\/\/[^\s]+/)[0]);
    assert.equal(link.origin + link.pathname, origin + "/reset-password");
    assert.equal(link.searchParams.get("id"), user._id);
    assert.ok(link.searchParams.get("token"));
    const path = "/api/users/resetPassword";
    const body = { ...Object.fromEntries(link.searchParams), newPassword: "Changed-123" };
    await request(path, 200, "POST", body);
    await request(path, 400, "POST", body);
    await request("/api/users/profile", 401, "GET", undefined, cookie);
    await t.waitFor(() => assert.equal(inbox.length, 2));
    assert.match(inbox[1].message, /Subject: Your Areyaai password was changed/);
    assert.doesNotMatch(inbox[1].message, /token=|Changed-123/);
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
    const page = await request("/api/prompts/scroll?limit=12", 200);
    assert.equal(page.prompts[0].promptContent, undefined);
    assert.equal(page.prompts[0].coverImage, data.coverImage);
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

test("direct upload is owner-bound, verified, and safe to retry", async t => {
    cloudinary.config({ cloud_name: "test", api_key: "123", api_secret: "server-only" });
    const user = await account("Uploader");
    const path = "/api/prompts/upload-signature";
    const file = { kind: "video", bytes: 512, owner: user.user._id };
    await request(path, 401, "POST", file);
    await request(path, 400, "POST", { ...file, bytes: 51 * 1024 * 1024 }, user.cookie);
    const signed = await request(path, 200, "POST", file, user.cookie);
    assert.ok(signed.fields.signature);
    assert.ok(!JSON.stringify(signed).includes("server-only"));
    const asset = {
        public_id: signed.fields.public_id, resource_type: "video", format: "mp4", bytes: file.bytes,
        width: 400, height: 300, secure_url: "https://example.org/verified.mp4"
    };
    const lookup = t.mock.method(cloudinary.api, "resource", async () => asset);
    const post = { ...fields, ticket: signed.ticket, coverImage: "https://example.org/fake.mp4" };
    const upload = "/api/prompts/upload";
    await request(upload, 400, "POST", { ...post, ticket: "wrong" }, user.cookie);
    const { readTicket } = await import("../services/directUpload.js");
    assert.equal(readTicket(post.ticket, "another-user"), null);
    lookup.mock.mockImplementationOnce(async () => ({ ...asset, bytes: 60000000 }));
    await request(upload, 415, "POST", post, user.cookie);
    const published = await request(upload, 201, "POST", post, user.cookie);
    assert.equal(published.data.coverImage, asset.secure_url);
    assert.equal(published.data.mediaWidth, asset.width);
    assert.equal(published.data.type, "video");
    const retry = await request(upload, 200, "POST", post, user.cookie);
    assert.equal(retry.data._id, published.data._id);
    assert.equal(lookup.mock.callCount(), 2);
});

test("verification codes expire, throttle resend and reject wrong values", async () => {
    const { default: Verification } = await import("../models/verification.model.js");
    const email = "verify@example.org";
    const path = "/api/users/verification-code";
    await request(path, 202, "POST", { email });
    const code = inbox.pop().message.replace(/=\r?\n/g, "").match(/code is (\d{6})/)[1];
    await request(path, 429, "POST", { email });
    const form = { email, fullName: "Verify", password: "Testing-123" };
    await request("/api/users/register", 400, "POST", { ...form, code: "000000" });
    const stored = await Verification.findOne({ email });
    assert.equal(stored.attempts, 1);
    assert.notEqual(stored.digest, code);
    await Verification.updateOne({ email }, { expiresAt: new Date(0) });
    await request("/api/users/register", 400, "POST", { ...form, code });
    assert.equal(await User.byEmail(email), null);
});
