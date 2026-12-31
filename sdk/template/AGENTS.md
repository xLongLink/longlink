# LongLink Solution

## Development

- DO use Bun 1.5 or later and commit `bun.lock`.
- DO run `bun run dev` and open the Editor URL with the LongLink web development server running.
- DO run `bun run typecheck` and `bun test` before submitting changes.
- DO test routes with `app.handle` and an isolated database as in `tests/projects.test.ts`.

## Backend

- DO use `@/` imports for modules under `src/`.
- DO define settings with TypeBox in `src/env.ts`.
- DO declare request and response schemas with Elysia's `t`.
- DO register `/api/` routes as Elysia plugins with `.use()` in `main.ts`.
- DO use the `roles` macro to override route permissions. Check record access in the handler.

## Database

- DON'T accept audit fields from clients.
- DO keep `users` from `longlink/schema` in the schema.
- DO register Drizzle tables and relations in `src/models/index.ts`.
- DO run `bun run generate` after schema changes. Review the SQL before `bun run migrate`.
- DO keep foreign keys relative to the Solution schema. Remove `"public".` from generated references.

## Views

- DO declare sidebar views in `solution.json`.
- DO use `views/name.html` for static pages in `src/views/` or `api/views/name` for server-rendered HTML.
- DO escape dynamic text with `Bun.escapeHTML`.
- DO use native forms with `method="post"` and a solution-relative `/api/` action.
