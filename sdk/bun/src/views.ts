import { Glob } from 'bun';
import path from 'node:path';
import { t } from 'elysia';
import { Value } from '@sinclair/typebox/value';
import { User } from './identity';

export interface Tab {
    path: string;
    label?: string;
    icon?: string;
    width?: 'wide' | 'compact';
}

const hash = t.String({ pattern: '^[a-f0-9]{64}$' });
const runtimeSchema = t.Object({ version: hash, modules: t.Record(t.String(), hash) });
const width = t.Union([t.Literal('wide'), t.Literal('compact')]);
const viewSchema = t.Object({ path: t.String(), route: t.String(), width: t.Optional(width) });
const developmentUser = t.Object({ role: t.String(), user: User });
const tabSchema = t.Object({ route: t.String(), label: t.Optional(t.String()), icon: t.Optional(t.String()) });
export const manifestSchema = t.Object({
    views: t.Array(viewSchema),
    development_users: t.Optional(t.Array(developmentUser)),
    tabs: t.Array(tabSchema),
    runtime: runtimeSchema
});

async function browserAssets(web: string) {
    const runtime: unknown = await Bun.file(path.join(web, 'views/runtime.json')).json();
    if (!Value.Check(runtimeSchema, runtime)) throw new Error('Invalid View runtime');
    const files = new Map<string, string>();
    for await (const file of new Glob('**/*').scan(web)) {
        files.set(`/${file}`, path.join(web, file));
    }
    for (const asset of ['/index.html', '/views/runtime.js', '/views/runtime.css']) {
        if (!files.has(asset)) throw new Error(`Missing frontend asset: ${asset}`);
    }
    return { files, runtime };
}

function viewRoute(stem: string) {
    const segments = stem.split('/').filter((part) => part !== 'index');
    const routeSegments = segments.map((part) => {
        if (/^\[[A-Za-z_]\w*\]$/u.test(part)) return `:${part.slice(1, -1)}`;
        if (!/^[\w.~-]+$/u.test(part) || part === '.' || part === '..') throw new Error(`Invalid View: ${stem}.jsx`);
        return part;
    });
    return `/${routeSegments.join('/')}`;
}

/** Build the manifest from the JSX files and the matching browser bundle. */
export async function frontend(directory: string, web: string, tabs?: Tab[]) {
    const { files, runtime } = await browserAssets(web);
    const paths = await Array.fromAsync(new Glob('**/*.jsx').scan(directory));
    paths.sort();
    const routes = new Set<string>();
    const views = paths.map((file) => {
        const stem = file.slice(0, -4);
        const route = viewRoute(stem);
        const key = route.toLowerCase().replaceAll(/:\w+/gu, ':');
        const source = `views/${stem}`;
        if (routes.has(key) || files.has(`/${source}`)) throw new Error(`Duplicate View: ${file}`);
        routes.add(key);
        files.set(`/${source}`, path.join(directory, file));
        return { path: source, route, width: tabs?.find((tab) => tab.path === file)?.width };
    });
    const navigation =
        tabs?.map(({ path: file, label, icon }) => {
            const index = paths.indexOf(file);
            if (index === -1) throw new Error(`Invalid tab: ${file}`);
            const view = views[index];
            if (view.route === '/' || view.route.includes(':')) throw new Error(`Invalid tab: ${file}`);
            return { route: view.route, label, icon };
        }) ?? views.filter(({ route }) => /^\/[^/:]+$/u.test(route)).map(({ route }) => ({ route }));
    if (new Set(navigation.map((tab) => tab.route)).size !== navigation.length) throw new Error('Duplicate tab');
    return { files, manifest: { views, tabs: navigation, runtime } };
}
