import { develop } from '@web/editor/build/develop';
import { missing, pages } from '@web/scripts/pages';

import platform from '@/platform/index.html';

const editor = await develop();
const documents = await pages();
const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 5173,
    development: true,
    routes: {
        '/editor': (request) => {
            const url = new URL(request.url);
            url.pathname = '/editor/';
            return Response.redirect(url);
        },
        '/editor/': platform,
        '/editor/admin/*': platform,
        '/editor/orgs/*': platform,
        '/editor/user/*': platform,
        '/editor/*': editor,
        '/login': platform,
        '/mcp/authorize': platform,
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
