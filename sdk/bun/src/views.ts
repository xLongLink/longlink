import { Glob } from "bun";
import { join } from "node:path";
import { t } from "elysia";
import { Value } from "@sinclair/typebox/value";
import { User } from "./identity";

export type Tab = {
    path: string;
    label?: string;
    icon?: string;
    width?: "wide" | "compact";
};

const hash = t.String({ pattern: "^[a-f0-9]{64}$" });
const runtimeSchema = t.Object({
    version: hash,
    modules: t.Record(t.String(), hash),
});
export const manifestSchema = t.Object({
    views: t.Array(
        t.Object({
            path: t.String(),
            route: t.String(),
            width: t.Optional(
                t.Union([t.Literal("wide"), t.Literal("compact")]),
            ),
        }),
    ),
    development_users: t.Optional(
        t.Array(t.Object({ role: t.String(), user: User })),
    ),
    tabs: t.Array(
        t.Object({
            route: t.String(),
            label: t.Optional(t.String()),
            icon: t.Optional(t.String()),
        }),
    ),
    runtime: runtimeSchema,
});

/** Build the manifest from the JSX files and the matching browser bundle. */
export async function frontend(directory: string, web: string, tabs?: Tab[]) {
    const runtime: unknown = await Bun.file(
        join(web, "views/runtime.json"),
    ).json();
    if (!Value.Check(runtimeSchema, runtime))
        throw new Error("Invalid View runtime");
    const files = new Map<string, string>();
    for await (const file of new Glob("**/*").scan(web)) {
        files.set(`/${file}`, join(web, file));
    }
    for (const asset of [
        "/index.html",
        "/views/runtime.js",
        "/views/runtime.css",
    ]) {
        if (!files.has(asset))
            throw new Error(`Missing frontend asset: ${asset}`);
    }
    const paths = Array.from(new Glob("**/*.jsx").scanSync(directory)).sort();
    const routes = new Set<string>();
    const views = paths.map((file) => {
        const stem = file.slice(0, -4);
        const segments = stem.split("/").filter((part) => part !== "index");
        const route =
            "/" +
            segments
                .map((part) => {
                    if (/^\[[A-Za-z_]\w*\]$/.test(part))
                        return `:${part.slice(1, -1)}`;
                    if (
                        !/^[\w.~-]+$/.test(part) ||
                        part === "." ||
                        part === ".."
                    )
                        throw new Error(`Invalid View: ${file}`);
                    return part;
                })
                .join("/");
        const key = route.toLowerCase().replace(/:\w+/g, ":");
        const path = `views/${stem}`;
        if (routes.has(key) || files.has(`/${path}`))
            throw new Error(`Duplicate View: ${file}`);
        routes.add(key);
        files.set(`/${path}`, join(directory, file));
        const width = tabs?.find((tab) => tab.path === file)?.width;
        return { path, route, width };
    });
    const navigation =
        tabs?.map(({ path, label, icon }) => {
            const view = views[paths.indexOf(path)];
            if (!view || view.route === "/" || view.route.includes(":"))
                throw new Error(`Invalid tab: ${path}`);
            return { route: view.route, label, icon };
        }) ??
        views
            .filter(({ route }) => /^\/[^/:]+$/.test(route))
            .map(({ route }) => ({ route }));
    if (new Set(navigation.map((tab) => tab.route)).size !== navigation.length)
        throw new Error("Duplicate tab");
    return { files, manifest: { views, tabs: navigation, runtime } };
}
