import { test } from "node:test";
import assert from "node:assert/strict";

Object.assign(process.env, {
    RESEND_API_KEY: "test-only", MAIL_FROM: "Areyaai <mail@example.org>",
    FRONTEND_URL: "https://areyaai.netlify.app", JWT_SECRET: "test"
});
const { sendVerificationCode, sendResetLink } = await import("../services/accountMail.js");

test("Resend submits account emails over HTTPS and rejects unsuccessful responses", async t => {
    const email = "test@example.org";
    const post = t.mock.method(globalThis, "fetch", async (url, options) => {
        assert.equal(url, "https://api.resend.com/emails");
        assert.equal(options.headers.Authorization, "Bearer test-only");
        assert.equal(options.method, "POST");
        const body = JSON.parse(options.body);
        assert.deepEqual(body.to, [email]);
        assert.equal(body.from, process.env.MAIL_FROM);
        assert.ok(body.html && body.text);
        return Response.json({ id: "accepted" });
    });
    await sendVerificationCode(email, "123456");
    await sendResetLink({ id: "user", email }, "token");
    assert.match(post.mock.calls[0].arguments[1].body, /123456/);
    assert.match(post.mock.calls[1].arguments[1].body, /areyaai.netlify.app\/reset-password/);
    for (const status of [403, 429, 500, 200]) {
        post.mock.mockImplementationOnce(async () => Response.json({}, { status }));
        await assert.rejects(sendVerificationCode(email, "123456"), /Resend rejected/);
    }
});

test("reset delivery failures are surfaced and permit immediate retry", async t => {
    const { generateResetPasswordLink } = await import("../controllers/user.controller.js");
    const { default: User } = await import("../models/user.model.js");
    const email = "test@example.org";
    t.mock.method(User, "byEmail", () => ({ select: () => ({ email, id: "test" }) }));
    const post = t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 403 }));
    const res = { status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
    await generateResetPasswordLink({ body: { email } }, res);
    assert.equal(res.code, 503);
    assert.equal(res.data.success, false);
    post.mock.mockImplementationOnce(async () => Response.json({ id: "accepted" }));
    await generateResetPasswordLink({ body: { email } }, res);
    assert.equal(res.data.success, true);
    assert.equal(post.mock.callCount(), 2);
});
