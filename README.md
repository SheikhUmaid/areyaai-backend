# AreyaAI backend

Express API for the AreyaAI prompt library. Use Node.js 24 and MongoDB.

## Local development

1. Run `npm ci` and copy `.env.example` to `.env`.
2. Set `DATABASE_URL`, `JWT_SECRET` and `SESSION_SECRET`. Use independent random secrets.
3. Run `npm run dev`. The default port is 5000.
4. Run `npm test` for integration tests. The first run downloads a temporary MongoDB binary. Tests use a separate local database and simulate Cloudinary.

## Render

Use `npm ci` to build and `npm run prod` to start. Set `NODE_ENV=production` and `FRONTEND_URL=https://areyaai.netlify.app`. Check `/health` for database readiness.

Google uses its original Render callback and finishes through the Netlify proxy to retain the session. Local development uses the same callback paths on http://localhost:5000.

- https://areyaai-backend.onrender.com/auth/google/callback
- https://areyaai.netlify.app/auth/facebook/callback

Set Cloudinary credentials with upload and Admin API resource read access. Allow the image resizing and video poster transformations used by feed cards.

### Resend and account verification

Verify a sending domain in Resend. Set `RESEND_API_KEY` and `MAIL_FROM` on Render only, using an address on that domain. The support Gmail inbox is separate. The backend calls the [Resend email API](https://resend.com/docs/api-reference/emails/send-email) over HTTPS. SMTP is used only when the API key is absent.

POST /api/users/verification-code with email, then POST /api/users/register with fullName, email, password and code. The code expires in 10 minutes, allows five attempts and can be reissued after 60 seconds. Registration sets the session cookie. Changing email also requires a code for the new address. Existing accounts can still log in.

Release both repositories together. Test with an inbox you control and check the delivery events in Resend. Provider acceptance cannot guarantee inbox placement. Missing configuration or a rejected email returns HTTP 503. Reset links expire after 15 minutes and work once. Changing the password via reset revokes the previous session and triggers a confirmation.

[Render Free services](https://render.com/docs/free) can take about a minute to wake up after 15 idle minutes. Use an always-on instance if live reads and writes must respond promptly after idle periods.

## SMTP mail

Set the following in the backend service environment or the ignored local `.env` file. Keep credentials out of Vite variables and source control.

- `SMTP_HOST` and `SMTP_PORT` select the provider endpoint. Port 465 uses implicit TLS. Other ports, including the default 587 and alternative 2525, require STARTTLS. Choose a port supported by both your host and mail provider.
- `SMTP_USER` and `SMTP_PASS` hold the provider's SMTP username and app password or SMTP key.
- `MAIL_FROM` should be a verified sender such as `"Areyaai <hello@example.org>"`. It defaults to the SMTP username if that is an email address.
- `FRONTEND_URL` must point to the public app that serves `/reset-password`.

Restart the API after changing settings. Run `npm run smtp:verify` in the same environment to check connection, TLS and authentication without sending a message. To check sender approval and delivery, request a reset for your own test account.

## API behavior

- Send credentials on browser requests. Authentication uses an HTTP-only cookie.
- Treat `pagination.nextCursor` as an opaque string. Send it back with the same filters and sort order.
- Request POST /api/prompts/upload-signature with owner, kind and bytes. Upload the file to the returned URL with the signed fields, then send the ticket and prompt details to POST /api/prompts/upload. The backend checks the asset with Cloudinary before publishing. A retry with the same ticket returns the original post. The legacy multipart route remains available. The app limits uploads to 50 MiB.
