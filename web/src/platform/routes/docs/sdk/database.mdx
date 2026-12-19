---
description: Use database services in a LongLink project.
updated: '2026-09-29'
---

Define your data with standard [SQLModel](https://sqlmodel.tiangolo.com/) models. The database session and connection are already available through `ctx.database`, so you can work directly with your data without additional setup.

**Why?**

The interface stays the same in every environment: an in-memory SQLite database for isolated tests, a local dev.db file during development, and a solution-scoped schema in the organization's database when deployed on the LongLink platform.

## Example

```python
from uuid import UUID, uuid4
from sqlmodel import Field, SQLModel
from longlink import Context


class Project(SQLModel, table=True):
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    name: str


async def create_project(ctx: Context) -> None:
    ctx.database.add(Project(name="Launch"))
    await ctx.database.commit()
```

## Users management

Each Solution owns a `users` table with each known user's ID, name, email, avatar, and profile update timestamp. Authenticated requests refresh the requesting user's profile before your route runs. Profiles remain at their last-seen values until the user returns; this table is not an organization membership directory. Use `Audit` for automatic attribution or standard SQLModel fields and relationships for named user roles.

`Audit` adds creation and update timestamps, matching Platform user IDs, and relationships to local users. Use it only for tables that need this history.

Declare `owner_id` with `Field(foreign_key="users.id")` and `owner` with `Relationship`. Set `foreign_keys` to distinguish the owner from audit relationships and `lazy="selectin"` to load the user for async access. Inherit from `SQLModel` instead of `Audit` if you do not need audit history.

```python
from uuid import UUID, uuid4
from sqlmodel import Field, Relationship
from longlink import Audit, Context, User


class Project(Audit, table=True):
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    name: str
    owner_id: UUID = Field(foreign_key="users.id")
    owner: User = Relationship(
        sa_relationship_kwargs={"foreign_keys": "[Project.owner_id]", "lazy": "selectin"}
    )


async def create_project(ctx: Context, owner: User) -> Project:
    """Create a project owned by an existing local user."""

    project = Project(name="Launch", owner_id=owner.id, owner=owner)
    ctx.database.add(project)
    await ctx.database.flush()
    return project


# Project structure after flush:
# id: generated UUID; name: "Launch"
# owner_id: owner.id; owner: User relationship
# created_id: request actor's ID; created_by: User relationship when loaded
```

## Migrations

After you add or change database models, run migrations to keep the schema aligned:

```bash
uv run longlink migrate
```
