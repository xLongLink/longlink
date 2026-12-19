import { Elysia, t } from "elysia";
import { sql } from "drizzle-orm";
import {
    developmentIdentity,
    developmentUsers,
    identity,
    permissions,
} from "./identity";
import { storage } from "./storage";
import type { Database } from "./database";
import type { Settings } from "./settings";
import { manifestSchema, type frontend } from "./views";

export { connect, type Database } from "./database";
export { settings } from "./settings";
export { permissions, User } from "./identity";
export { frontend } from "./views";
export { run } from "./runtime";

const ok = t.Object({ ok: t.Boolean() });

/** Create an Elysia application with LongLink services and signed endpoint grants. */
export function longlink(
    config: Settings,
    database: Database,
    web: Awaited<ReturnType<typeof frontend>>,
) {
    let catalog: ReturnType<typeof permissions> | undefined;
    const app = new Elysia({ strictPath: true, systemRouter: false });
    return app
        .decorate({ database, storage: storage(config) })
        .derive(
            { as: "global" },
            async ({ request, route, status, cookie }) => {
                const method = request.method;
                if (config.mode !== "production") {
                    const profile = developmentIdentity(
                        config.mode === "development"
                            ? cookie["longlink-development-user"].value
                            : undefined,
                    );
                    if (!profile)
                        return status(401, {
                            detail: "Invalid development identity",
                        });
                    if (
                        profile.role === "read" &&
                        !["GET", "HEAD", "OPTIONS"].includes(method)
                    ) {
                        return status(403, { detail: "Read-only access" });
                    }
                    return { user: profile.user };
                }
                if (request.headers.has("upgrade"))
                    return status(403, { detail: "Upgrade unavailable" });
                if (
                    method === "GET" &&
                    (route === "/health" || route === "/ready")
                )
                    return { user: null };
                const principal = await identity(
                    request,
                    config.env.LONGLINK_IDENTITY_SECRET,
                );
                if (!principal)
                    return status(401, { detail: "Authentication required" });
                if (
                    !principal.user &&
                    !["GET", "HEAD", "OPTIONS"].includes(method)
                ) {
                    return status(403, { detail: "Read-only access" });
                }
                if (
                    method !== "GET" ||
                    !["/*", "/views.json"].includes(route)
                ) {
                    catalog ??= permissions(app);
                    const index = catalog.endpoints.findIndex(
                        (item) => item.method === method && item.path === route,
                    );
                    if (
                        index < 0 ||
                        principal.access.catalog !== catalog.digest ||
                        !principal.access.endpoints.includes(index)
                    ) {
                        return status(403, { detail: "Permission denied" });
                    }
                }
                return { user: principal.user };
            },
        )
        .get("/health", () => ({ ok: true }), { response: ok })
        .get(
            "/ready",
            async ({ status }) => {
                try {
                    await database.execute(sql`select 1`);
                    return { ok: true };
                } catch {
                    return status(503, { ok: false });
                }
            },
            { response: { 200: ok, 503: ok } },
        )
        .get(
            "/views.json",
            () => ({
                ...web.manifest,
                development_users:
                    config.mode === "development"
                        ? developmentUsers
                        : undefined,
            }),
            { response: manifestSchema },
        )
        .get(
            "/*",
            ({ path, redirect, status }) => {
                const file = web.files.get(
                    path.replace(/%5B/gi, "[").replace(/%5D/gi, "]"),
                );
                if (file) {
                    const source = file.endsWith(".jsx");
                    return new Response(
                        Bun.file(file),
                        source
                            ? {
                                  headers: {
                                      "content-type":
                                          "text/plain; charset=utf-8",
                                  },
                              }
                            : {},
                    );
                }
                if (path === "/" && web.manifest.tabs.length)
                    return redirect(web.manifest.tabs[0].route);
                if (
                    path.startsWith("/api/") ||
                    path.startsWith("/assets/") ||
                    path.startsWith("/views/") ||
                    path.startsWith("/_longlink/")
                ) {
                    return status(404, { detail: "Not found" });
                }
                return new Response(Bun.file(web.files.get("/index.html")!));
            },
            {
                response: {
                    200: t.Any(),
                    404: t.Object({ detail: t.String() }),
                },
            },
        );
}
