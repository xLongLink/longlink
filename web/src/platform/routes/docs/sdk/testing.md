---
description: Test LongLink projects and their Views.
updated: '2026-09-28'
---

Test your application with standard [pytest](https://docs.pytest.org/en/stable/) workflows. Use `TestClient` to run the application with isolated in-memory services, without configuring a separate test environment.

**Why?**

Tests stay fast, isolated, and reproducible while using the same application code as development and production. The database and storage are created in memory for each test run, so tests do not depend on external services or local setup.

```bash
uv run pytest <filename>
```

## Example

```python
from main import app
from longlink.testclient import TestClient


client = TestClient(app)


def test_healthcheck() -> None:
    """Return the LongLink runtime health payload."""
    response = client.get("/health")

    assert response.status_code == 200
```
