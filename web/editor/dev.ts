import { resolve, sep } from 'node:path';

import { develop } from './build/develop';

export function serve(port: number) {
    const root = resolve(import.meta.dir, 'dist');
    return Bun.serve({
        hostname: '127.0.0.1',
        port,
        async fetch(request) {
            let path: string;
            try {
                path = decodeURIComponent(new URL(request.url).pathname);
            } catch {
                return new Response(null, { status: 400 });
            }
            if (!path.startsWith('/editor/')) return new Response(null, { status: 404 });
            const file = resolve(root, path.slice('/editor/'.length) || 'index.html');
            if (file.startsWith(root + sep) && (await Bun.file(file).exists())) {
                return new Response(Bun.file(file));
            }
            return new Response(null, { status: 404 });
        }
    });
}

if (import.meta.main) {
    const server = Bun.serve({ hostname: '127.0.0.1', port: Number(Bun.env.WEB_PORT ?? 5173), fetch: await develop() });
    console.log(`VSWork http://localhost:${server.port}/editor/ (watching src/)`);
}
