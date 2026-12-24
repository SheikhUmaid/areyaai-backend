# AreyaAI backend

Express API for the AreyaAI prompt library. Use Node.js 24 and MongoDB.

## Local development

1. Run `npm ci` and copy `.env.example` to `.env`.
2. Set `DATABASE_URL`, `JWT_SECRET` and `SESSION_SECRET`. Use independent random secrets.
3. Run `npm run dev`. The default port is 5000.
4. Run `npm test` for integration tests. The first run downloads a temporary MongoDB binary. Tests use a separate local database and simulate Cloudinary.

## Render

Use `npm ci` to build and `npm run prod` to start. Set `NODE_ENV=production` and `FRONTEND_URL=https://areyaai.netlify.app`. Check `/health` for database readiness.

Configure Google with `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Register `https://areyaai-backend.onrender.com/auth/google/callback` as the redirect URI. Leave Facebook settings empty to disable Facebook login.

Prompt publishing requires Cloudinary credentials.

## SMTP mail

Set the following in the backend service environment or the ignored local `.env` file. Keep credentials out of Vite variables and source control.

- `SMTP_HOST` and `SMTP_PORT` select the provider endpoint. Port 465 uses implicit TLS. Other ports, including the default 587 and alternative 2525, require STARTTLS. Choose a port supported by both your host and mail provider.
- `SMTP_USER` and `SMTP_PASS` hold the provider's SMTP username and app password or SMTP key.
- `MAIL_FROM` should be a verified sender such as `"Areyaai <hello@example.org>"`. It defaults to the SMTP username if that is an email address.
- `FRONTEND_URL` must point to the public app that serves `/reset-password`.

Restart the API after changing settings. Run `npm run smtp:verify` in the same environment to check connection, TLS and authentication without sending a message. To check sender approval and delivery, request a reset for your own test account.

Without SMTP settings the reset request returns 503 for everyone. With SMTP configured, valid requests get the same response before account lookup and delivery. The API limits requests to one email per address per minute. Reset links expire after 15 minutes and work once. A successful reset sends a separate confirmation. Check backend logs for delivery error codes. Reset links are never printed to the server console.

## API behavior

- Send credentials on browser requests. Authentication uses an HTTP-only cookie.
- Treat `pagination.nextCursor` as an opaque string. Send it back with the same filters and sort order.
- Media uploads accept multipart field `image` up to 50 MiB. Publishing waits for media storage. Retry a busy upload after HTTP 503.
