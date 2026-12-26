<div align="center">

<img src="dev/readme/architecture.svg" alt="LongLink architecture: Solutions on Kubernetes are in beta. Workspaces on OpenStack are planned." />

<h3>Organize processes and data</h3>

We aim to connect information and processes that businesses and public services rely on.<br />
Our **goal** is to reduce repetitive work, lower administrative costs and simplify everyday operations.

[![Website: longlink.dev](https://img.shields.io/badge/Website-longlink.dev-ffb020)](https://www.longlink.dev/)
[![Why? Docs](https://img.shields.io/badge/Why%3F-Docs-ffb020)](https://www.longlink.dev/docs/)
[![npm version](https://img.shields.io/npm/v/longlink)](https://www.npmjs.com/package/longlink)
[![Tests](https://github.com/xLongLink/longlink/actions/workflows/tests.yml/badge.svg)](https://github.com/xLongLink/longlink/actions/workflows/tests.yml)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

</div>

<br />

## Solutions

<p align="center">
  <img src="dev/readme/solutions.webp" width="820" alt="A factory, a globe, and a pyramid represent your industry, your country, and the way you work." />
</p>

### Getting started

Install [Bun](https://bun.sh/) 1.5 or later.

```bash
bun create xLongLink/sample my-solution
cd my-solution
bun run dev
```

Open the URL printed by `bun run dev`. See the [sample Solution](https://github.com/xLongLink/sample) and [SDK guide](https://www.longlink.dev/docs/sdk/).

Solutions now require Bun. [Migrate existing Python Solutions](https://www.longlink.dev/docs/sdk/#migrating-an-existing-python-solution) before redeploying them.

<br />

## Workspaces

TODO

<br />

## Contribute to LongLink

Run these commands from the repository root:

```bash
make apt   # Ubuntu, Debian, ...
```

### Develop the Platform

```bash
make up     # Create or resume local infrastructure
make api    # Start the API and leave it running
make seed   # In another terminal, after API startup completes
make web    # In the second terminal, after seeding finishes
make down   # Stop local services without deleting data
```

Sign in locally with `admin@admin.com` (password: `admin`) and check email in [Mailpit](http://localhost:8025/).

### Develop the Bun SDK

```bash
make sdk
```

<br />
<br />

---

<div align="center">
LongLink 2026

[License](./LICENSE) &nbsp; - &nbsp; [Contributing](./CONTRIBUTING.md) &nbsp; - &nbsp; [Code of Conduct](./CODE_OF_CONDUCT.md) &nbsp; - &nbsp; [Contact](mailto:info@longlink.dev)

</div>

---
