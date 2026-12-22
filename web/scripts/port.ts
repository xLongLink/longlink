import { createServer } from 'node:net';

const server = createServer();
server.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EADDRINUSE') throw error;
    console.error('LongLink requires http://localhost:5173. Stop the server using port 5173 and try again.');
    process.exit(1);
});
await new Promise<void>((resolve) => {
    server.listen(5173, '127.0.0.1', () => server.close(() => resolve()));
});
