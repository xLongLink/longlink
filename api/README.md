<div align="center">

<img src="../banner.png" alt="LongLink banner" />

</div>

> [!WARNING]
> LongLink is under active development. APIs may change before 1.0.

<br />

## LongLink Platform API

LongLink provides the shared foundation for running Solutions.
The Platform API manages organizations, users, access,
deployments, and supporting infrastructure.

<br />

## Encryption key rotation

The API encrypts stored database passwords, kubeconfigs, storage credentials,
Solution secrets, and revision environment values with `ENCRYPTION_KEY`.

To rotate the key, stop all API instances and other database writers, then back
up the database and securely retain its current key. In the API's `.env` or secret
configuration, set `OLD_ENCRYPTION_KEY` to the current key and `ENCRYPTION_KEY` to
a new random key (generate one with `openssl rand -base64 48`). Never commit keys.

From `api/`, run:

```bash
uv run alembic upgrade head
```

After schema migrations, the command automatically re-encrypts protected fields
in a transaction and verifies the stored results before committing. It also runs
when the schema is already at head. Values already readable with the new key are
unchanged, so rerunning is safe. An unreadable value aborts and rolls back the
rotation without logging secrets. Schema DDL rollback depends on the database.
Rotation is not performed for downgrades, stamps, autogeneration, or upgrades to
specific revision IDs; offline `--sql` upgrades to head reject rotation.

After success, remove `OLD_ENCRYPTION_KEY` and restart every API instance using the
new `ENCRYPTION_KEY`. Retain the old key securely while older backups need it.
After failure, keep the API stopped until the issue is resolved or restore the
backup and its corresponding key. For a fresh database or ordinary migration,
leave `OLD_ENCRYPTION_KEY` unset.

<br />

## Release

The API is published as a Linux AMD64 container image on GitHub Container
Registry.

| Name   | Image                        | Tag                        |
| ------ | ---------------------------- | -------------------------- |
| Stable | `ghcr.io/xlonglink/longlink` | `v<major>.<minor>.<patch>` |



<br />

## Develop the Platform

### Stripe

```bash
make stripe         # From the root folder
```

Use any future expiry, such as `12/30`, any three-digit CVC, such as `123`, and any test name and address. 
See [Stripe's testing documentation](https://docs.stripe.com/testing) for more scenarios.

| Card number           |                                          |
| --------------------- | ------------------------------------------------ |
| `4242 4242 4242 4242` | Visa: successful registration and payments       |
| `5555 5555 5555 4444` | Mastercard: successful registration and payments |
| `4000 0000 0000 0341` | Can be saved, but subsequent payments decline    |


### MCP

Run `make api` and `make web` in separate terminals. Set `PUBLIC_URL` in
`api/.env` to `http://localhost:5173` and restart the API if needed.

From the root folder, start MCP Inspector:

```bash
make mcp
```

Open the URL printed by Inspector, including its session token.
Choose **Add Servers → Add manually**, set the server ID to `longlink`,
select **Streamable HTTP**, and enter `http://localhost:5173/api/v1/mcp`.
Add the server and connect, then complete OAuth in the browser.

Sign in, choose one organization, and select the Solutions to authorize.
Solutions must be deployed with the current SDK and have runtime permissions
assigned to your user. Use Inspector to list tools and call an operation.

In **Account Settings → Connected apps**, remove a Solution or disconnect
the app to verify that access is revoked.


<br />

<br />

---

<div align="center">
LongLink 2026

[License](../LICENSE) &nbsp; - &nbsp; [Contributing](../CONTRIBUTING.md) &nbsp; - &nbsp; [Code of Conduct](../CODE_OF_CONDUCT.md) &nbsp; - &nbsp; [Contact](mailto:info@longlink.dev)

</div>

---
