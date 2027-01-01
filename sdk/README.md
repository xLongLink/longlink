# LongLink SDK

Build LongLink Solutions with Bun. Each Solution combines API routes, database models, and HTML views.

## Create a Solution

Install [Bun](https://bun.sh/) 1.5 or later. Run these commands in an empty directory:

```bash
bun create xLongLink/sample .
bun run dev
```

Use the Solution URL printed by the sample to access its local HTTP server.

## Customize the sample

Start in `main.ts` for routes and `solution.json` for view definitions.

- Define [API routes](https://github.com/xLongLink/longlink/blob/main/docs/sdk/routes.md) in `src/routes/`.
- Edit [database models](https://github.com/xLongLink/longlink/blob/main/docs/sdk/database.md) in `src/models/`.
- Build [HTML views](https://github.com/xLongLink/longlink/blob/main/docs/sdk/views.md) in `src/views/` or serve them from `/api/views/`.

Run `bun run typecheck` and `bun test` to check your changes.

[SDK documentation](https://github.com/xLongLink/longlink/tree/main/docs/sdk)
