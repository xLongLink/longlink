<div align="center">

<img src="banner.png" alt="LongLink banner" />

<h3 >
Create the tools your company always needed
</h3 >

Build dashboards, workflows, and internal tools with TypeScript on Bun or with Python. <br /> Develop, deploy, and manage them in LongLink.

[![Tests](https://github.com/xLongLink/longlink/actions/workflows/tests.yml/badge.svg)](https://github.com/xLongLink/longlink/actions/workflows/tests.yml)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Python versions](https://img.shields.io/pypi/pyversions/longlink)](https://pypi.org/project/longlink/)
[![PyPI version](https://img.shields.io/pypi/v/longlink)](https://pypi.org/project/longlink/)

</div>

<br />

## What it does

LongLink is an open-source platform for building and running custom business tools:

- ⚡ **Two SDKs**: Use Elysia, TypeBox, and Drizzle on Bun or FastAPI, Pydantic, and SQLModel in Python.
- 🖥️ **Built-in UI**: Build modern interfaces without the complexity of maintaining a complete frontend.
- 👥 **User management**: Built-in authentication, organizations, roles, and permissions.
- ☁️ **Managed infrastructure**: Databases, storage, logging, and deployment handled by the platform.
- 🤖 **AI integration**: Expose your applications to AI agents through an MCP server.
- 📦 **Portable**: Applications run as standard containers.

<br />

## Getting started

Install [Bun](https://bun.sh/) 1.5 or later.

```bash
bun create xLongLink/sample my-solution
cd my-solution
bun run dev
```

Open the URL printed by `bun run dev` to create, edit, and delete projects. See the [sample Solution](https://github.com/xLongLink/sample) and [SDK guide](https://www.longlink.dev/docs/sdk/).

### Python

Install Python 3.12 or later and [`uv`](https://docs.astral.sh/uv/). In an empty directory, run:

```bash
uvx --from longlink longlink init --folder . --ci github
uv sync --group dev
uv run longlink dev
```

Open `http://127.0.0.1:1707` to preview your Solution. Changes to your application are automatically reloaded during development.

> [!WARNING]
> LongLink is under active development. APIs may change before version 1.0.

<br />

## How it works

The Bun starter keeps the API, data models, and Views in one Solution:

```text
├── main.ts             # Application entry point
├── src/
│   ├── env.ts          # Environment settings
│   ├── models/         # Drizzle tables and relations
│   ├── schemas/        # TypeBox schemas
│   ├── routes/         # Elysia endpoints
│   └── views/          # JSX user interfaces
├── migrations/         # Database migrations
├── tests/              # Automated tests
└── package.json        # Scripts and dependencies
```

<br />

## Where it can be used

LongLink is designed for business processes that need more than spreadsheets, manual work, or generic software. It lets you build applications tailored to how your organization actually operates:

- 🛠️ **Internal tools**: Build dashboards, admin / employee portals and custom applications for everyday operations.
- 🔄 **Workflow automation**: Manage approvals, requests, task assignments, and multi-step processes.
- 🗂️ **Data management**: Create applications to collect, validate, organize, and maintain business data.
- 📋 **Operations management**: Track orders, inventory, projects, resources, and other operational activities.

<br />

## Why LongLink

AI has made custom software faster and cheaper to create. As the cost of building applications falls, more business processes can be expressed directly in software. However, without the right engineering foundations, complexity, fragility, and technical debt can gradually erode those initial benefits over time.

Each project becomes a Solution. The Platform handles authentication, permissions, deployment, storage, logging, and governance.

Specific workflows can be customized through code, built quickly with modern AI-assisted tooling, and maintained using standard engineering practices. LongLink brings software-development principles to operational processes, making them testable, reviewable, and maintainable.

<br />

## Contribute to LongLink

Run these commands from the repository root:

```bash
make apt   # Ubuntu, Debian, ...
```

### Develop the Platform

```bash
make up     # Create local infrastructure
make api    # Start the API and leave it running
make seed   # In another terminal, after API startup completes
make web    # In the second terminal, after seeding finishes
```

The default development email address is `admin@admin.com`, and the password is `admin`.

`make seed` keeps the deployed sample. To replace it and delete its database and attachments, run `make seed RESET_SAMPLE=1`.

View local verification, password-reset, and invitation emails in [Mailpit](http://localhost:8025/) after running `make up`.

### Develop the SDK runtime

For Bun, run:

```bash
cd web
bun install --frozen-lockfile
cd ../sdk/bun
bun install --frozen-lockfile
bun run dev
```

For Python, run:

```bash
make sdk
```

`make sdk` and `make seed` reuse the local project in `sdk/python/dev`.

### Stop local services

```bash
make down
```

Run `make up` to resume. To delete the local cluster, registry, mail and API database, run `make clear CONFIRM=1`. This keeps your `.env` files and local sample project.

<br />
<br />

---

<div align="center">
LongLink 2026

[License](./LICENSE) &nbsp; - &nbsp; [Contributing](./CONTRIBUTING.md) &nbsp; - &nbsp; [Code of Conduct](./CODE_OF_CONDUCT.md) &nbsp; - &nbsp; [Contact](mailto:info@longlink.dev)

</div>

---
