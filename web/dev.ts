import { develop } from './editor/build/develop';
import platform from './src/platform/index.html';

const editor = await develop();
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
        '/*': platform
    }
});

console.log(`LongLink http://localhost:${server.port}/`);
