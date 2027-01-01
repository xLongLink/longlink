import { resolve, sep } from 'node:path';

import platform from '../../../src/platform/index.html';

export function serve(port: number) {
    const root = resolve(import.meta.dir, '../../dist');
    return Bun.serve({
        hostname: '127.0.0.1',
        port,
        routes: {
            '/editor/': platform,
            '/editor/user/*': platform,
            '/editor/orgs/*': platform,
            '/00000000-0000-4000-8000-000000000002/*': platform
        },
        async fetch(request) {
            let path: string;
            try {
                path = decodeURIComponent(new URL(request.url).pathname);
            } catch {
                return new Response(null, { status: 400 });
            }
            if (!path.startsWith('/editor/')) return new Response(null, { status: 404 });
            const file = resolve(root, path.slice('/editor/'.length));
            if (file.startsWith(root + sep) && (await Bun.file(file).exists())) {
                return new Response(Bun.file(file));
            }
            return new Response(null, { status: 404 });
        }
    });
}
