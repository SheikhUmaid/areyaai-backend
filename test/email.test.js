import { test } from "node:test";
import assert from "node:assert/strict";

Object.assign(process.env, { RESEND_API_KEY: "", SMTP_HOST: "", SMTP_USER: "", SMTP_PASS: "", NODE_ENV: "production" });
const { smtpConfig, verifySmtp, emailConfigured } = await import("../services/email.service.js");

test("SMTP config selects TLS and requires a usable sender and port", () => {
    const env = { SMTP_HOST: "smtp.example.org", SMTP_USER: "mail@example.org", SMTP_PASS: "test" };
    const defaults = smtpConfig(env);
    assert.equal(defaults.from, env.SMTP_USER);
    assert.equal(defaults.options.port, 587);
    assert.equal(defaults.options.secure, false);
    assert.equal(defaults.options.requireTLS, true);
    const implicit = smtpConfig({ ...env, SMTP_PORT: "465" });
    assert.equal(implicit.options.secure, true);
    assert.equal(implicit.options.requireTLS, false);
    assert.equal(smtpConfig({ ...env, SMTP_USER: "apikey" }), null);
    assert.equal(smtpConfig({ ...env, SMTP_PASS: "" }), null);
    for (const port of ["0", "-1", "70000", "abc"]) {
        assert.equal(smtpConfig({ ...env, SMTP_PORT: port }), null);
    }
});

test("missing SMTP settings disable recovery before account lookup", async () => {
    const { generateResetPasswordLink } = await import("../controllers/user.controller.js");
    assert.equal(emailConfigured, false);
    await assert.rejects(verifySmtp, /not configured/);
    const response = {
        status(code) { this.code = code; return this; },
        json(body) { this.body = body; }
    };
    await generateResetPasswordLink({ body: { email: "test@example.org" } }, response);
    assert.equal(response.code, 503);
    assert.equal(response.body.success, false);
});
