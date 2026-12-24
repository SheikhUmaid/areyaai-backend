import { emailConfigured, verifySmtp } from "../services/email.service.js";

if (!emailConfigured) {
    console.error("Check SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM.");
    process.exitCode = 1;
} else {
    try {
        await verifySmtp();
        console.log("SMTP connection and authentication succeeded. No email was sent.");
    } catch (error) {
        console.error("SMTP verification failed", error.code || "unknown error", error.responseCode || "");
        process.exitCode = 1;
    }
}
