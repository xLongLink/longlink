import { branding } from './branding';

const sdk = Bun.argv[2] === 'sdk';
const files: Record<string, Response | typeof proxy> = {};
for (const path of new Bun.Glob('**/*').scanSync('public')) {
    files[`/${path}`] = new Response(Bun.file(`public/${path}`));
}
for (const [name, file] of Object.entries(branding)) {
    files[`/${name}`] = new Response(file);
}

async function proxy(request: Request) {
    const url = new URL(request.url);
    url.host = 'localhost:8000';
    return await fetch(new Request(url, request), { redirect: 'manual' });
}

if (sdk) {
    files['/views.json'] = proxy;
    files['/views/*'] = proxy;
}

const server = Bun.serve({
    hostname: (process.env.VITE_DEV_HOST ?? '') || 'localhost',
    port: Number((process.env.VITE_DEV_PORT ?? '') || 5173),
    idleTimeout: 150,
    development: true,
    routes: {
        ...files,
        '/api': proxy,
        '/api/*': proxy,
        '/.well-known/*': proxy,
        '/*': sdk
            ? (await import('../src/solution/index.html')).default
            : (await import('../src/platform/index.html')).default
    }
});
console.log(server.url.href);
