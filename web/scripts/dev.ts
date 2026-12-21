import { branding } from './branding';

const sdk = Bun.argv[2] === 'sdk';
const files: Record<string, Response | typeof proxy> = {};
for await (const path of new Bun.Glob('**/*').scan('public')) {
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

const page = sdk ? await import('../src/solution/index.html') : await import('../src/platform/index.html');
const { DEV_HOST = '', DEV_PORT = '' } = process.env;
const server = Bun.serve({
    hostname: DEV_HOST || 'localhost',
    port: Number(DEV_PORT || 5173),
    idleTimeout: 150,
    routes: { ...files, '/api': proxy, '/api/*': proxy, '/.well-known/*': proxy, '/*': page.default }
});
await Bun.write(Bun.stdout, `\n  Bun v${Bun.version}\n\n  ➜  Local:   ${server.url.href}\n\n`);
