# LongLink SDK

Build LongLink Solutions with Bun. Each Solution combines API routes, database models, and HTML views.

## Create a Solution

Install [Bun](https://bun.sh/) 1.5 or later. Run these commands in an empty directory:

```bash
bun create xLongLink/sample .
bun run dev
```

Run `bun run --cwd web dev` in the LongLink repository and open the Editor URL printed by the sample.

## Customize the sample

Start in `main.ts` for routes and `solution.json` for sidebar entries.

- Define [API routes](https://www.longlink.dev/docs/sdk/routes/) in `src/routes/`.
- Edit [database models](https://www.longlink.dev/docs/sdk/database/) in `src/models/`.
- Build [HTML views](https://www.longlink.dev/docs/sdk/views/) in `src/views/` or serve them from `/api/views/`.

Run `bun run typecheck` and `bun test` to check your changes.

[SDK documentation](https://www.longlink.dev/docs/sdk/)
