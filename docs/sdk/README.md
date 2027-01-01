# LongLink SDK

## Create a Solution

Install [Bun](https://bun.sh/) 1.5 or later. Create a project in a new or empty directory.

```bash
bun create xLongLink/sample my-solution
cd my-solution
```

## Local development

```bash
bun install
bun run dev
```

## Migrating an existing Python Solution

The platform now runs the image entrypoint with `migrate` before deployment. Existing Python images cannot run this command. Prepare a Bun image before redeploying. The upgrade does not convert running containers or their data.

1. Create a Bun project and convert the views to HTML. Register the pages in `solution.json`.
2. Port your [routes and roles](routes.md) to Elysia and your [environment settings](environments.md) to TypeBox.
3. Map existing tables and columns in [Drizzle](database.md). Back up the database and attachments. Review the migration SQL against a copy of the existing schema before deploying. Drizzle does not read Alembic history.
4. Run `bun run typecheck` and `bun test`. [Build the image](building.md) and test migrations, access controls, and stored files in a separate environment.

## Guides

- [Building](building.md)
- [Database](database.md)
- [Environments](environments.md)
- [Routes](routes.md)
- [Storage](storage.md)
- [Testing](testing.md)
- [Views](views.md)
