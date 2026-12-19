import { $ } from "bun";
import { cp, mkdir, rm } from "node:fs/promises";

const web = ".build/web";
const assets = ".build/sdk/python/longlink/.static";
await mkdir(assets, { recursive: true });
await rm(web, { recursive: true, force: true });
for (const entry of [
    "package.json",
    "bun.lock",
    "patches",
    "src",
    "scripts",
    "public",
    "react-router.config.ts",
    "vite.config.ts",
    "vite.views.config.ts",
    "tsconfig.app.json",
    "tsconfig.json",
    "tsconfig.node.json",
]) {
    await cp(`../../web/${entry}`, `${web}/${entry}`, { recursive: true });
}
await $`bun install --frozen-lockfile`.cwd(web);
await $`bun run build:sdk:bundle --logLevel warn`.cwd(web);
await rm("dist/web", { recursive: true, force: true });
await cp(`${assets}/web`, "dist/web", { recursive: true });
