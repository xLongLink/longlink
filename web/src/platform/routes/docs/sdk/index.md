---
description: Build LongLink Solutions as standard Python and FastAPI services with the Solution SDK.
updated: '2026-07-10'
---

Business processes evolve over time. Requirements change, exceptions happen, and the people involved may change. As information becomes fragmented, more time is spent finding data, reconstructing decisions, coordinating people, and correcting mistakes.

Build dedicated tools with established Python libraries: use [FastAPI](https://github.com/fastapi/fastapi) for routes, [SQLModel](https://sqlmodel.tiangolo.com/) for data, and [Pydantic](https://docs.pydantic.dev/latest/) for validation. Define your processes, rules, and workflows in Python. Focus on the core logic while LongLink handles the infrastructure.

## Create a Solution

**GitHub**

```bash
uvx --from longlink longlink init --folder . --ci github
```

**Standalone**

```bash
uvx --from longlink longlink init --folder .
```

## Local Development

```bash
uv sync --group dev
uv run longlink dev
```

Open [http://127.0.0.1:1707](http://127.0.0.1:1707) to preview your Solution.
