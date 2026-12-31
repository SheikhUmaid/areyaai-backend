import { FRONTEND_URL } from "../utils/frontendUrl.js";
import { sendEmail } from "./email.service.js";

export const resetMinutes = 15;

function accountMail(to, { subject, title, message, action, url, note }) {
    const href = url.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
    return sendEmail({
        to, subject,
        text: `Areyaai\n\n${title}\n\n${message}\n\n${action}\n${url}\n\n${note}`,
        html: `<!doctype html>
<html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f5f5f4;font-family:Arial,sans-serif;color:#1c1917">
  <div style="padding:28px 14px">
    <div style="max-width:480px;margin:auto;padding:28px 24px;border:1px solid #e7e5e4;border-radius:20px;background:white">
      <strong style="font-size:20px;color:#1d4ed8">Areyaai</strong>
      <h1 style="font-size:25px;margin:28px 0 12px">${title}</h1>
      <p style="font-size:16px;line-height:1.5">${message}</p>
      <a href="${href}" style="display:inline-block;padding:15px 22px;margin:8px 0;background:#1d4ed8;color:#fff;font-weight:bold;border-radius:12px;text-decoration:none">${action}</a>
      <p style="font-size:14px;color:#57534e;line-height:1.5">${note}</p>
      <p style="border-top:1px solid #e7e5e4;padding-top:18px;font-size:13px;color:#57534e">If the button doesn't work, copy this link into your browser.</p>
      <a href="${href}" style="font-size:13px;word-break:break-all;color:#1d4ed8">${href}</a>
    </div>
  </div>
</body></html>`,
    });
}

export function sendResetLink(user, token) {
    const query = new URLSearchParams({ id: user.id, token });
    return accountMail(user.email, {
        subject: "Reset your Areyaai password",
        title: "Reset your password",
        message: `Use this single-use link to choose a new password. It expires in ${resetMinutes} minutes.`,
        action: "Reset password",
        url: `${FRONTEND_URL}/reset-password?${query}`,
        note: "If you didn't request a reset, ignore this email. Your password will stay the same.",
    });
}

export function sendResetConfirmation(email) {
    return accountMail(email, {
        subject: "Your Areyaai password was changed",
        title: "Your password was changed",
        message: "Your Areyaai password was reset and your previous sessions have been signed out.",
        action: "Log in to Areyaai",
        url: `${FRONTEND_URL}/login`,
        note: "If you didn't make this change, use Forgot password on the login page to secure your account.",
    });
}

export function sendVerificationCode(email, code) {
    return sendEmail({
        to: email, subject: "Verify your Areyaai email",
        text: 'Your Areyaai verification code is ' + code + '. It expires in 10 minutes. Never share this code.',
        html: '<h1>Verify your Areyaai email</h1><p>Enter this code in the app within 10 minutes.</p>' +
            '<strong style="font-size:28px;letter-spacing:5px">' + code + '</strong><p>Never share this code. If you did not request it, ignore this email.</p>'
    });
}
