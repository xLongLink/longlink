import { t } from 'elysia';
import { Value } from '@sinclair/typebox/value';
import type { TObject } from '@sinclair/typebox';

export function environment<T extends TObject>(schema: T, source: Record<string, string | undefined> = Bun.env) {
    const values = Object.fromEntries(Object.keys(schema.properties).map((name) => [name, source[name]]));
    const converted = Value.Convert(schema, Value.Default(schema, values));
    if (!Value.Check(schema, converted)) {
        const fields = new Set(Array.from(Value.Errors(schema, converted), (issue) => issue.path.slice(1)));
        throw new Error(`Missing or invalid environment: ${[...fields].join(', ')}`);
    }
    return Value.Decode(schema, converted);
}

const required = t.String({ pattern: '\\S' });
const production = t.Object({
    LONGLINK_ENV: t.Literal('production'),
    LONGLINK_IDENTITY_SECRET: required,
    LONGLINK_DATABASE_HOST: required,
    LONGLINK_DATABASE_PORT: t.String({ pattern: '^[1-9][0-9]{0,4}$' }),
    LONGLINK_DATABASE_NAME: required,
    LONGLINK_DATABASE_USERNAME: required,
    LONGLINK_DATABASE_PASSWORD: required,
    LONGLINK_DATABASE_SCHEMA: t.String({ pattern: '^(?:[a-zA-Z_][a-zA-Z0-9_]{0,62}|[0-9a-f]{32})$' }),
    LONGLINK_DATABASE_CERTIFICATE: required,
    LONGLINK_STORAGE_BUCKET: t.String({ pattern: '^[a-z0-9][a-z0-9.-]*[a-z0-9]$' }),
    LONGLINK_STORAGE_PREFIX: required,
    LONGLINK_STORAGE_REGION: required,
    LONGLINK_STORAGE_USERNAME: required,
    LONGLINK_STORAGE_PASSWORD: required,
    LONGLINK_STORAGE_ENDPOINT_URL: t.String({ pattern: '^https://[^/?#@\\s]+/?$' }),
    LONGLINK_STORAGE_CERTIFICATE: t.Optional(required)
});

/** Require explicit local mode before allowing unsigned requests. */
export function settings(env: Record<string, string | undefined> = Bun.env) {
    const mode = env.LONGLINK_ENV;
    if (mode === 'development' || mode === 'testing') {
        return { mode, schema: 'public' } as const;
    }
    if (!Value.Check(production, env)) {
        const fields = new Set(Array.from(Value.Errors(production, env), (issue) => issue.path.slice(1)));
        throw new Error(`Missing or invalid settings: ${[...fields].join(', ')}`);
    }
    if (Number(env.LONGLINK_DATABASE_PORT) > 65_535) throw new Error('Invalid database port');
    return { mode: 'production' as const, schema: env.LONGLINK_DATABASE_SCHEMA, env };
}

export type Settings = ReturnType<typeof settings>;
