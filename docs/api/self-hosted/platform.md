# Self-hosted platform

Prepare a PostgreSQL database, an SMTP server, and an HTTPS reverse proxy.
Copy the [environment example](https://github.com/xLongLink/longlink/blob/main/api/.env.sample) to `.env`. Replace the development settings and secrets before starting the container.

```bash
docker run --env-file .env -p 127.0.0.1:8000:8000 ghcr.io/xlonglink/longlink:latest
```

Forward requests from the proxy on the same host to `http://127.0.0.1:8000`. [Connect Compute](compute.md) to run Solutions.

## Environment variables

The Platform sets the sole administrator’s email and password at startup.

| Required variable | Value                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------- |
| `ADMIN_EMAIL`     | Administrator email address.                                                                      |
| `ADMIN_PASSWORD`  | Strong administrator password.                                                                    |
| `DATABASE_URL`    | Database URL with an async driver, such as `postgresql+asyncpg://user:password@db:5432/longlink`. |
| `SESSION_KEY`     | Random signing secret of at least 32 characters. Use the same value across restarts and replicas. |
| `ENCRYPTION_KEY`  | Separate secret of at least 32 characters for stored infrastructure credentials. Back it up.      |
| `SMTP_HOST`       | Mail server for account verification and password resets.                                         |

| Variable         | Default                 | Configuration                                                                   |
| ---------------- | ----------------------- | ------------------------------------------------------------------------------- |
| `PUBLIC_URL`     | `http://localhost:5173` | Set the public HTTPS origin without a path. Only loopback addresses allow HTTP. |
| `SMTP_PORT`      | `587`                   | Integer from 1 to 65535.                                                        |
| `SMTP_TRANSPORT` | `starttls`              | Use `starttls` or `tls` in production. `plain` disables encryption.             |
| `SMTP_FROM`      | `no-reply@longlink.dev` | Sender address your mail provider allows.                                       |

For each optional feature, set both variables or omit both.

| Feature             | Variables                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| SMTP authentication | `SMTP_USERNAME` and `SMTP_PASSWORD`                                                               |
| Google sign-in      | `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`                                         |
| GitHub sign-in      | `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET`                                         |
| Payments            | `STRIPE_SECRET_KEY` (secret or restricted key) and `STRIPE_WEBHOOK_SECRET` (starts with `whsec_`) |
