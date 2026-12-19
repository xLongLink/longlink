import { jwtVerify } from "jose";
import { t, type AnyElysia } from "elysia";
import { Value } from "@sinclair/typebox/value";

const access = t.Object({
    catalog: t.String({ pattern: "^[a-f0-9]{64}$" }),
    endpoints: t.Array(t.Integer({ minimum: 0, maximum: 511 }), {
        maxItems: 512,
    }),
});
const profile = t.Object({
    name: t.String({ maxLength: 255 }),
    email: t.String({ format: "email", maxLength: 254 }),
    avatar: t.Optional(t.String({ maxLength: 2048 })),
    updated_at: t.String({ format: "date-time" }),
});
export const User = t.Object({
    id: t.String({ format: "uuid" }),
    ...profile.properties,
});
export const developmentUsers = [
    {
        role: "read",
        user: {
            id: "00000000-0000-0000-0000-000000000002",
            name: "Read user",
            email: "read@example.com",
            avatar: "",
            updated_at: "1970-01-01T00:00:00Z",
        },
    },
    {
        role: "write",
        user: {
            id: "00000000-0000-0000-0000-000000000003",
            name: "Write user",
            email: "write@example.com",
            avatar: "",
            updated_at: "1970-01-01T00:00:00Z",
        },
    },
];

export function developmentIdentity(value: unknown) {
    if (value === undefined) return developmentUsers[1];
    try {
        const selected = typeof value === "string" ? JSON.parse(value) : value;
        return developmentUsers.find(
            ({ user }) => user.id === selected?.user?.id,
        );
    } catch {
        return undefined;
    }
}
const claims = t.Union([
    t.Object({ sub: t.Literal("anonymous"), profile: t.Null(), access }),
    t.Object({ sub: t.String({ format: "uuid" }), profile, access }),
]);
const read = new Set(["GET", "HEAD", "OPTIONS"]);

/** Match the Platform's sorted endpoint indices and serialized field order. */
export function permissions(app: AnyElysia) {
    const endpoints = app.routes
        .filter(({ path }) => path.startsWith("/api/"))
        .map(({ path, method }) => {
            if (
                !read.has(method) &&
                !["POST", "PATCH", "PUT", "DELETE"].includes(method)
            ) {
                throw new Error(`Unsupported method: ${method}`);
            }
            return {
                path,
                roles: read.has(method) ? ["read", "write"] : ["write"],
                method,
            };
        });
    const key = (endpoint: (typeof endpoints)[number]) =>
        `${endpoint.method} ${endpoint.path}`;
    endpoints.sort((left, right) => {
        const a = key(left);
        const b = key(right);
        return a < b ? -1 : a > b ? 1 : 0;
    });
    if (
        new Set(endpoints.map(key)).size !== endpoints.length ||
        endpoints.length > 512 ||
        endpoints.some(({ path }) => path.length > 512)
    ) {
        throw new Error("Invalid endpoint catalog");
    }
    const catalog = JSON.stringify({ endpoints });
    if (Buffer.byteLength(catalog) > 262144)
        throw new Error("Endpoint catalog too large");
    const digest = new Bun.CryptoHasher("sha256").update(catalog).digest("hex");
    return { catalog, digest, endpoints };
}

/** Verify the signed principal before exposing any profile or grants. */
export async function identity(request: Request, secret: string) {
    const token = request.headers.get("x-longlink-identity");
    if (!token) return null;
    try {
        const { payload } = await jwtVerify(
            token,
            new TextEncoder().encode(secret),
            {
                algorithms: ["HS256"],
                audience: "longlink:identity",
                requiredClaims: ["exp", "iat", "sub"],
                maxTokenAge: 300,
            },
        );
        if (!Value.Check(claims, payload)) return null;
        const user = payload.profile && { ...payload.profile, id: payload.sub };
        return { user, access: payload.access };
    } catch {
        return null;
    }
}
