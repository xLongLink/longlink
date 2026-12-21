# LongLink Solution

## Development

- DO use Bun 1.5 or later and commit `bun.lock`.
- DO run `bun run dev` to preview the Solution at http://127.0.0.1:8000.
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

- DO register each `src/views/*.jsx` file in `tabs` in `main.ts`.
- DO default-export one React component per View without package imports.
- DO use `useApi` and `useForm` for Solution requests. Call external services from the backend.
- DO check `node_modules/longlink/dist/jsx/frontend.d.ts` for available components, props, and hooks.
