import { drizzle } from 'drizzle-orm/postgres-js';
import { permissions } from './identity';
import type { AnyElysia } from 'elysia';
import { connect, type Database } from './database';
import { settings, type Settings } from './settings';

function listen(app: AnyElysia, config: Settings) {
    app.listen({
        hostname: config.mode === 'production' ? '0.0.0.0' : '127.0.0.1',
        port: Number(Bun.env.PORT ?? 8000)
    });
    process.once('SIGTERM', () => {
        void app.stop().catch((error: unknown) => {
            console.error(error);
            process.exitCode = 1;
        });
    });
}

/** Run the same executable for migration jobs, image inspection and HTTP traffic. */
export async function run(
    migrationsFolder: string,
    createApp: (config: Settings, database: Database) => Promise<AnyElysia>
) {
    const config = settings();
    const command = Bun.argv[2];
    if (command === 'permissions') {
        const app = await createApp(config, drizzle.mock());
        console.log(permissions(app).catalog);
        return;
    }
    if (command && command !== 'migrate') throw new Error(`Unknown command: ${command}`);
    const connection = await connect(config);
    if (command === 'migrate') {
        try {
            await connection.migrate(migrationsFolder);
        } finally {
            await connection.close();
        }
        return;
    }

    try {
        if (config.mode !== 'production') await connection.migrate(migrationsFolder);
        const app = await createApp(config, connection.database);
        app.onStop(connection.close);
        listen(app, config);
    } catch (error) {
        await connection.close();
        throw error;
    }
}
