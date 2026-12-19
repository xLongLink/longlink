import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { SignJWT } from "jose";
import { Elysia, t } from "elysia";
import {
    connect,
    frontend,
    longlink,
    permissions,
    settings,
} from "@xlonglink/sdk";
import { storage } from "../src/storage";

const secret = crypto.randomUUID();
const config = settings({
    LONGLINK_ENV: "production",
    LONGLINK_IDENTITY_SECRET: secret,
    LONGLINK_DATABASE_HOST: "localhost",
    LONGLINK_DATABASE_PORT: "1",
    LONGLINK_DATABASE_NAME: "test",
    LONGLINK_DATABASE_USERNAME: "test",
    LONGLINK_DATABASE_PASSWORD: "test",
    LONGLINK_DATABASE_SCHEMA: "test",
    LONGLINK_DATABASE_CERTIFICATE: "unused",
    LONGLINK_STORAGE_ENDPOINT_URL: "https://storage.invalid",
    LONGLINK_STORAGE_USERNAME: "test",
    LONGLINK_STORAGE_PASSWORD: "test",
    LONGLINK_STORAGE_BUCKET: "test",
    LONGLINK_STORAGE_PREFIX: "solutions/test/",
    LONGLINK_STORAGE_REGION: "us-east-1",
});
const root = await mkdtemp("./.runtime-");
const connection = await connect(config);
const user = {
    name: "User",
    email: "user@example.com",
    updated_at: new Date().toISOString(),
};
const subject = crypto.randomUUID();
const web = `${root}/web`;
const views = `${root}/views`;
let writes = 0;

beforeAll(async () => {
    await mkdir(`${web}/views`, { recursive: true });
    await mkdir(`${views}/projects`, { recursive: true });
    await Bun.write(
        `${web}/views/runtime.json`,
        JSON.stringify({ version: "a".repeat(64), modules: {} }),
    );
    for (const path of ["index.html", "views/runtime.js", "views/runtime.css"])
        await Bun.write(`${web}/${path}`, path);
    await Bun.write(`${views}/projects.jsx`, "Projects");
    await Bun.write(`${views}/projects/[id].jsx`, "Detail");
});

afterAll(async () => {
    await connection.close();
    await rm(root, { recursive: true });
});

async function application() {
    const app = longlink(
        config,
        connection.database,
        await frontend(views, web),
    );
    app.get("/api/me", ({ user }) => user?.id ?? "guest", {
        response: t.String(),
    });
    app.use(
        new Elysia().post(
            "/api/items/:id",
            ({ params }) => {
                writes++;
                return params.id;
            },
            { params: t.Object({ id: t.Integer() }), response: t.Number() },
        ),
    );
    return app;
}

async function signed(
    path: string,
    catalog: string,
    endpoints: number[],
    guest = false,
    method = "GET",
) {
    const token = await new SignJWT({
        profile: guest ? null : user,
        access: { catalog, endpoints },
    })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(guest ? "anonymous" : subject)
        .setAudience("longlink:identity")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(new TextEncoder().encode(secret));
    return new Request(`http://localhost${path}`, {
        method,
        headers: { "x-longlink-identity": token },
    });
}

test("only liveness succeeds without authentication when the database is unavailable", async () => {
    const app = await application();
    const get = (path: string) =>
        app.handle(new Request(`http://localhost${path}`));

    expect(await (await get("/health")).json()).toEqual({ ok: true });
    expect((await get("/ready")).status).toBe(503);
    expect((await get("/views.json")).status).toBe(401);
    expect((await get("/api/me")).status).toBe(401);
});

test("signed grants bind to the actual method, route pattern and current catalog", async () => {
    const app = await application();
    const { digest } = permissions(app);
    const path = "/api/items/42";
    const before = writes;

    for (const request of [
        await signed(path, digest, [0], false, "POST"),
        await signed(path, "0".repeat(64), [1], false, "POST"),
        await signed(path, digest, [1], true, "POST"),
    ]) {
        expect((await app.handle(request)).status).toBe(403);
    }
    expect(writes).toBe(before);
    expect(
        await (await app.handle(await signed("/api/me", digest, [0]))).text(),
    ).toBe(subject);
    app.listen({ hostname: "127.0.0.1", port: 0 });
    try {
        const request = await signed(path, digest, [1], false, "POST");
        const result = await fetch(new URL(path, app.server!.url), {
            method: "POST",
            headers: request.headers,
        });
        expect(await result.json()).toBe(42);
        expect(writes).toBe(before + 1);
    } finally {
        await app.stop();
    }
});

test("guest navigation resolves catalog paths to JSX and browser assets", async () => {
    const app = await application();
    const get = async (path: string) =>
        await app.handle(await signed(path, permissions(app).digest, [], true));

    const manifest = await (await get("/views.json")).json();
    expect(manifest.tabs).toEqual([{ route: "/projects" }]);
    const detail = manifest.views.find(
        (view: { route: string }) => view.route === "/projects/:id",
    );
    expect(await (await get(`/${detail.path}`)).text()).toBe("Detail");
    expect(await (await get("/projects/42")).text()).toBe("index.html");
    expect(await (await get("/views/runtime.js")).text()).toBe(
        "views/runtime.js",
    );
});

test("local storage keeps nested writes and deletes inside the Solution", async () => {
    const files = storage(
        settings({
            LONGLINK_ENV: "development",
        }),
        `${root}/files`,
    );
    const data = new TextEncoder().encode("sample");
    await files.write("nested/file", data);

    expect(new TextDecoder().decode(await files.read("nested/file"))).toBe(
        "sample",
    );
    await expect(files.write("../views/projects.jsx", data)).rejects.toThrow();
    expect(await Bun.file(`${views}/projects.jsx`).text()).toBe("Projects");
    await files.delete("nested/file");
    await expect(files.read("nested/file")).rejects.toThrow();
});
