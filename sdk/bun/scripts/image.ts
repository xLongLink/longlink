import { $ } from "bun";
import { version } from "../package.json";

if (process.platform !== "linux" || process.arch !== "x64")
    throw new Error("Build the image on Linux x64");
await $`bun run frontend`;
await $`bun run build`;
const catalog =
    await $`LONGLINK_ENV=development dist/solution permissions`.text();
const tag = Bun.argv[2] ?? "longlink-bun:local";
await $`docker build -f template/Dockerfile --label dev.longlink.permissions=${catalog.trim()} --label org.opencontainers.image.version=${version} -t ${tag} .`;
