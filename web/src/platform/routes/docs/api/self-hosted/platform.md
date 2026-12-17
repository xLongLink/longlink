---
description: Install the LongLink Platform Docker image and configure environment variables.
updated: '2026-10-29'
---

The Platform API and web interface are released as a [single container image](https://ghcr.io/xlonglink/longlink). Provide a separate PostgreSQL database, an SMTP server, and an HTTPS reverse proxy for public access. Compute runs your Solutions and is installed separately.

```bash
docker run ghcr.io/xlonglink/longlink:latest
```

## Environment variables

See the [environment example](https://github.com/xLongLink/longlink/blob/main/api/.env.sample) for their settings.

`PUBLIC_URL` — string · default: http://localhost:5173

Public HTTPS origin without a path. HTTP is allowed only for loopback development.

`SESSION_KEY` — string · required

Session signing secret with at least 32 characters. Keep stable across restarts and replicas.

`ENCRYPTION_KEY` — string · required

Encrypts stored infrastructure credentials. At least 32 characters; retain and back up this key.

`ADMIN_EMAIL` — email · required

Platform administrator email. The sole administrator is reconciled on startup.

`ADMIN_PASSWORD` — string · required

Platform administrator password, reconciled on startup. Use a strong password.

`DATABASE_URL` — string · required

Platform database connection URL, including its asynchronous driver, credentials, and database name.

`SMTP_HOST` — string · required

SMTP server for account verification and password reset emails.

`SMTP_PORT` — integer · default: 587

SMTP server port, from 1 to 65535.

`SMTP_TRANSPORT` — "plain" | "starttls" | "tls" · default: starttls

SMTP connection security. Use starttls or tls for hosted deployments.

`SMTP_FROM` — email · default: no-reply@longlink.dev

Sender address. Configure an address your SMTP provider permits.

`SMTP_USERNAME` — string · optional

SMTP authentication username. Configure together with SMTP_PASSWORD or omit both.

`SMTP_PASSWORD` — string · optional

SMTP authentication password. Requires SMTP_USERNAME.

`GOOGLE_OAUTH_CLIENT_ID` — string · optional

Enables Google sign-in when configured with GOOGLE_OAUTH_CLIENT_SECRET.

`GOOGLE_OAUTH_CLIENT_SECRET` — string · optional

Google OAuth client secret. Requires GOOGLE_OAUTH_CLIENT_ID.

`GITHUB_OAUTH_CLIENT_ID` — string · optional

Enables GitHub sign-in when configured with GITHUB_OAUTH_CLIENT_SECRET.

`GITHUB_OAUTH_CLIENT_SECRET` — string · optional

GitHub OAuth client secret. Requires GITHUB_OAUTH_CLIENT_ID.

`STRIPE_SECRET_KEY` — string · optional

Stripe secret or restricted API key. Configure with STRIPE_WEBHOOK_SECRET to enable payments.

`STRIPE_WEBHOOK_SECRET` — string · optional

Stripe webhook signing secret beginning with whsec\_. Requires STRIPE_SECRET_KEY.
