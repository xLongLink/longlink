import { t } from 'elysia';
import { Value } from '@sinclair/typebox/value';
import type { Static, TObject, TProperties } from '@sinclair/typebox';

export const environmentFields: { name: string; required: boolean; description?: string }[] = [];

function inspectEnvironment(schema: TObject) {
    for (const [name, field] of Object.entries(schema.properties)) {
        environmentFields.push({
            name,
            required: schema.required?.includes(name) === true && field.default === undefined,
            description: field.description
        });
    }
}

/** Validate Solution settings when the module loads, except during inspection and migrations. */
export function environment<T extends TProperties>(
    properties: T,
    source?: Record<string, string | undefined>
): Static<TObject<T>>;
export function environment(properties: TProperties, source: Record<string, string | undefined> = Bun.env): unknown {
    const schema = t.Object(properties);
    const command = Bun.argv.at(2);
    if (command === 'environments') inspectEnvironment(schema);
    if (command === 'environments' || command === 'permissions' || command === 'migrate' || command === 'python') {
        return new Proxy(
            {},
            {
                get() {
                    throw new Error('Environment unavailable during inspection or migration');
                }
            }
        );
    }
    return validateEnvironment(schema, source);
}

function validateEnvironment(schema: TObject, source: Record<string, string | undefined>) {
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
