import { drizzle } from 'drizzle-orm/postgres-js';
import { permissions } from './identity';
import type { AnyElysia } from 'elysia';
import { connect, type Database, type Schema } from './database';
import { settings, type Settings } from './settings';

type CreateApp<S extends Schema> = (config: Settings, database: Database<S>) => Promise<AnyElysia>;

async function stop(app: AnyElysia) {
    try {
        await app.stop();
    } catch (error) {
        process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
        process.exitCode = 1;
    }
}

function listen(app: AnyElysia, config: Settings) {
    const development = config.mode === 'development';
    app.listen(
        {
            hostname: config.mode === 'production' ? '0.0.0.0' : '127.0.0.1',
            port: Number(Bun.env.PORT ?? (development ? 0 : 8000))
        },
        (server) => {
            if (development) process.stdout.write(`Solution: ${server.url.origin}\n`);
        }
    );
    process.once('SIGTERM', () => {
        void stop(app);
    });
}

/** Run the same executable for migration jobs, image inspection and HTTP traffic. */
export async function run<S extends Schema = Record<string, never>>(
    migrationsFolder: string,
    createApp: CreateApp<S>,
    schema?: S
) {
    const config = settings();
    const command = Bun.argv.at(2) ?? '';
    if (command === 'permissions') {
        const app = await createApp(config, drizzle.mock<S>({ schema }));
        process.stdout.write(`${permissions(app).catalog}\n`);
        return;
    }
    // The Platform passes the legacy Python invocation as args to the image entrypoint.
    const migrationJob = Bun.deepEquals(Bun.argv.slice(2), ['python', '-m', 'longlink.database.migrations']);
    if (command === 'migrate' || migrationJob) await migrate(config, migrationsFolder);
    else if (command === '') await serve(config, migrationsFolder, { createApp, schema });
    else throw new Error(`Unknown command: ${command}`);
}

async function migrate(config: Settings, migrationsFolder: string) {
    const connection = await connect(config);
    try {
        await connection.migrate(migrationsFolder);
    } finally {
        await connection.close();
    }
}

async function serve<S extends Schema>(
    config: Settings,
    migrationsFolder: string,
    { createApp, schema }: { createApp: CreateApp<S>; schema?: S }
) {
    const connection = await connect(config, schema);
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
