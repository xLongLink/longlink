# Database

Define tables with Drizzle. Each Solution uses PGlite locally and a dedicated PostgreSQL schema when deployed.

```typescript
import { pgTable, text, uuid } from 'drizzle-orm/pg-core';
import type { Database } from 'longlink';

export const projects = pgTable('projects', {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull()
});

async function createProject(database: Database) {
    await database.insert(projects).values({ name: 'Launch' });
}
```

## Users and audit fields

Before each authorized request handler runs, LongLink updates the caller’s profile in the Solution’s `users` table.
Profiles reflect the last request. Use organization settings to check current membership.

The starter registers `users` in `src/models/index.ts`. Older profiles cannot overwrite newer ones.

Spread `audit` into a Drizzle table to track `createdAt`, `updatedAt`, `createdBy`, and `updatedBy`. The user columns hold UUIDs. They can be null for existing rows or writes outside a user request.

```typescript
import { relations } from 'drizzle-orm';
import { pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { audit, users } from 'longlink/schema';

export const projects = pgTable('projects', {
    id: uuid().defaultRandom().primaryKey(),
    name: text().notNull(),
    ...audit
});

export const projectRelations = relations(projects, ({ one }) => ({
    creator: one(users, { fields: [projects.createdBy], references: [users.id] })
}));
```

Export tables and relations from `src/models/index.ts` and include them in its `schema` object. Pass `schema` to `longlink({ schema })` and to `connect(config, schema)` in tests.

```typescript
const rows = await database.query.projects.findMany({ with: { creator: { columns: { name: true } } } });
```

Drizzle sets audit values for inserts and updates. Raw SQL bypasses Drizzle's hooks. Keep audit fields out of request bodies.

## Migrations

```bash
bun run generate
bun run migrate
```
