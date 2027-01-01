import { develop } from '@web/scripts/editor/develop';
import { missing, pages } from '@web/scripts/pages';

import platform from '@/platform/index.html';
import workspace from '@/workspace.html';

const documents = await pages();
function redirectEditor(request: Request) {
    const url = new URL(request.url);
    url.pathname = '/';
    return Response.redirect(url, 308);
}
const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 5173,
    development: true,
    routes: {
        '/': platform,
        '/index.html': redirectEditor,
        '/editor': platform,
        '/editor/': platform,
        '/editor/workspace.html': workspace,
        ...develop(),
        '/login': platform,
        '/auth/*': platform,
        '/admin/*': platform,
        '/user/*': platform,
        '/orgs/*': platform,
        '/site.css': Bun.file('public/site.css'),
        '/favicon.svg': Bun.file('public/favicon.svg'),
        '/*': (request) => {
            const page = documents.get(new URL(request.url).pathname.replace(/\/$/, ''));
            return new Response(page ?? missing, {
                status: page ? 200 : 404,
                headers: { 'Content-Type': 'text/html; charset=utf-8' }
            });
        }
    }
});

console.log(`LongLink http://localhost:${server.port}/`);
