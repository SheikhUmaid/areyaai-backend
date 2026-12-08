import "dotenv/config";
import nodemailer from "nodemailer";

/**
 * Sends email over SMTP (works with Gmail, Resend, Brevo, Mailgun, SES, ...).
 * Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM in .env.
 *
 * Without SMTP settings in development, the email is printed to the server log
 * instead, so the reset flow can still be tested locally. In production it fails.
 */

const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

const transporter = smtpConfigured
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        secure: Number(process.env.SMTP_PORT) === 465, // 465 = TLS from the start, 587 = STARTTLS
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    })
    : null;

export async function sendEmail({ to, subject, text, html }) {
    if (!transporter) {
        if (process.env.NODE_ENV === "production") {
            throw new Error("SMTP is not configured (set SMTP_HOST, SMTP_USER, SMTP_PASS)");
        }
        console.log(`\n[Email] SMTP not configured - email NOT sent. Development preview:\n  To: ${to}\n  Subject: ${subject}\n  ${text}\n`);
        return;
    }
    await transporter.sendMail({
        from: process.env.MAIL_FROM || process.env.SMTP_USER,
        to,
        subject,
        text,
        html,
    });
}
