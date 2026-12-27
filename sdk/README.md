# LongLink SDK

Build LongLink Solutions with Bun. Each Solution combines API routes, database models, and React views.

## Create a Solution

Install [Bun](https://bun.sh/) 1.5 or later. Run these commands in an empty directory:

```bash
bun create xLongLink/sample .
bun run dev
```

Open the URL printed in the terminal to try the sample project manager.

## Customize the sample

Start in `main.ts` to see how the sample registers routes and views.

- Define [API routes](https://www.longlink.dev/docs/sdk/routes/) in `src/routes/`.
- Edit [database models](https://www.longlink.dev/docs/sdk/database/) in `src/models/`.
- Build [React views](https://www.longlink.dev/docs/sdk/views/) in `src/views/`.

Run `bun run typecheck` and `bun test` to check your changes.

[SDK documentation](https://www.longlink.dev/docs/sdk/)
