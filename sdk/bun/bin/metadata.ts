import { t } from 'elysia';

export const variable = /^(?!LONGLINK_)[A-Za-z_][A-Za-z0-9_]{0,252}$/u;
const description = t.Nullable(t.String());
const field = t.Object({
    name: t.String({ pattern: variable.source }),
    required: t.Boolean(),
    description: t.Optional(description)
});
const endpoint = t.Object({ path: t.String(), method: t.String(), roles: t.Array(t.String()) });
export const permissions = t.Object({ endpoints: t.Array(endpoint, { maxItems: 512 }) });
export const environments = t.Array(field, { maxItems: 100 });
