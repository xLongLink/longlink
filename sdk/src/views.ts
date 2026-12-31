import path from 'node:path';
import { t } from 'elysia';
import { Value } from '@sinclair/typebox/value';
import { User } from './identity';

const identifier = t.String({ pattern: '^[a-z][a-z0-9-]{0,63}$' });
const view = t.Object({
    id: identifier,
    title: t.String({ minLength: 1, maxLength: 100, pattern: '\\S' }),
    page: t.String({ pattern: '^(?:views/(?:[\\w-]+/)*[\\w-]+\\.html|api/views/[\\w-]+)$' }),
    icon: t.Optional(identifier)
});
const solution = t.Object(
    { icon: t.Optional(identifier), views: t.Array(view, { minItems: 1, maxItems: 100 }) },
    { additionalProperties: false }
);
const developmentUser = t.Object({ role: t.String(), user: User });
export const manifestSchema = t.Object({
    ...solution.properties,
    development_users: t.Optional(t.Array(developmentUser))
});

export async function frontend(root = '.') {
    const manifest: unknown = await Bun.file(path.join(root, 'solution.json')).json();
    if (!Value.Check(solution, manifest)) throw new Error('Invalid solution.json');
    const files = new Map<string, string>();
    const ids = new Set(manifest.views.map((item) => item.id));
    if (ids.size !== manifest.views.length) throw new Error('Duplicate view ID');
    for (const { page } of manifest.views.filter((item) => item.page.startsWith('views/'))) {
        const file = path.join(root, 'src', page);
        if (!(await Bun.file(file).exists())) throw new Error(`Missing view: ${page}`);
        files.set(`/${page}`, file);
    }
    return { files, manifest };
}
