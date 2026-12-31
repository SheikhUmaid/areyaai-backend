import "dotenv/config";
import nodemailer from "nodemailer";

export function smtpConfig(env) {
    const host = env.SMTP_HOST?.trim();
    const user = env.SMTP_USER?.trim();
    const pass = env.SMTP_PASS;
    const from = env.MAIL_FROM?.trim() || user;
    const port = Number(env.SMTP_PORT?.trim() || 587);
    if (!host || !user || !pass?.trim() || !from?.includes("@") || /[\r\n]/.test(from)
        || !Number.isInteger(port) || port < 1 || port > 65535) return null;

    return {
        from,
        options: {
            host, port, auth: { user, pass },
            secure: port === 465,
            requireTLS: port !== 465,
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 20000,
            disableFileAccess: true,
            disableUrlAccess: true,
        },
    };
}

const config = smtpConfig(process.env);
const transport = config && nodemailer.createTransport(config.options);
const key = process.env.RESEND_API_KEY?.trim();
const from = process.env.MAIL_FROM?.trim();
export const emailConfigured = key ? Boolean(from?.includes("@") && !/[\r\n]/.test(from)) : Boolean(transport);

export async function verifySmtp() {
    if (!transport) throw new Error("SMTP is not configured");
    await transport.verify();
}

export async function sendEmail({ to, subject, text, html }) {
    if (!emailConfigured) throw new Error("Mail is not configured");
    if (key) {
        const response = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
            body: JSON.stringify({ from, to: [to], subject, text, html }),
            signal: AbortSignal.timeout(10000)
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.id) {
            throw Object.assign(new Error("Resend rejected email"), { code: "RESEND_" + response.status });
        }
        return;
    }
    await transport.sendMail({ from: config.from, to: { address: to }, subject, text, html });
}
