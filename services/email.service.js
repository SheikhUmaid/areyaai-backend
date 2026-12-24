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
export const emailConfigured = Boolean(transport);

export async function verifySmtp() {
    if (!transport) throw new Error("SMTP is not configured");
    await transport.verify();
}

export async function sendEmail({ to, subject, text, html }) {
    if (!transport) throw new Error("SMTP is not configured");
    await transport.sendMail({ from: config.from, to: { address: to }, subject, text, html });
}
