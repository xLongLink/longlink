<div align="center">

<img src="dev/readme/architecture.svg" alt="LongLink opens code, documents, spreadsheets, design, audio and video in one workspace." />

<h3>The cloud editor for all your files</h3>

We aim to connect information and processes that businesses and public services rely on.<br />
Our **goal** is to reduce repetitive work, lower administrative costs and simplify everyday operations.

[![Website: longlink.dev](https://img.shields.io/badge/Website-longlink.dev-ffb020)](https://www.longlink.dev/)
[![Why? Docs](https://img.shields.io/badge/Why%3F-Docs-ffb020)](https://www.longlink.dev/docs/)
[![npm version](https://img.shields.io/npm/v/longlink)](https://www.npmjs.com/package/longlink)
[![Tests](https://github.com/xLongLink/longlink/actions/workflows/tests.yml/badge.svg)](https://github.com/xLongLink/longlink/actions/workflows/tests.yml)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

</div>

<br />

## Editor

<p align="center">
  <img src="dev/readme/editor.svg" width="820" alt="The browser editor sends a session token to the local workspace server to open project files." />
</p>

## Connect a local server

```sh
curl -fsSL https://longlink.dev/editor/install.sh | sh
```

<br />

## Solutions

<p align="center">
  <img src="dev/readme/solutions.webp" width="820" alt="A factory, a globe, and a pyramid represent your industry, your country, and the way you work." />
</p>

<div align="center">

**Define how work is done, validate information and coordinate processes.**

</div>

### Create a solution

Install [Bun](https://bun.sh/) 1.5 or later. Run these commands in an empty directory:

```bash
bun create xLongLink/sample .
bun dev
```

<br />

## Contribute to LongLink

```bash
make apt   # Ubuntu, Debian, ...

# Develop the Platform
make up     # Create or resume local infrastructure
make api    # Start the API and leave it running
make seed   # In another terminal, after API startup completes
make web    # In the second terminal, after seeding finishes
make down   # Stop local services without deleting data

# Develop the SDK
make sdk
```

Sign in locally with `admin@admin.com` (password: `admin`) and check email in [Mailpit](http://localhost:8025/).

<br />

## Release

```bash
git fetch origin main
git tag vX.Y.Z origin/main
git push origin vX.Y.Z
```

<br />

---

<div align="center">
LongLink 2026

[License](./LICENSE) &nbsp; - &nbsp; [Contributing](#contribute-to-longlink) &nbsp; - &nbsp; [Contact](mailto:info@longlink.dev)

</div>

---
