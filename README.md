<div align="center">

<img src="dev/readme/editor.svg" width="820" alt="One browser editor connects to a workstation, a mini PC, a laptop, a server, a virtual machine, and a single-board computer." />

<h3>An editor in the cloud</h3>

All your workstations and agents in a single, familiar interface.

[![Website: longlink.dev](https://img.shields.io/badge/Website-longlink.dev-ffb020)](https://www.longlink.dev/)
[![Tests](https://img.shields.io/badge/Tests-GitHub_Actions-2088FF)](https://github.com/xLongLink/longlink/actions)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

</div>

<br />

## Connect a local server

```sh
curl -fsSL https://longlink.dev/install.sh | sh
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

# Develop the solutions SDK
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
