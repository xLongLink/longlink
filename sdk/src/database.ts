import postgres from 'postgres';
import { drizzle, type PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import type { PgliteQueryResultHKT } from 'drizzle-orm/pglite';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import type { Settings } from './settings';
import type { User } from './identity';
import { actor, users } from './audit';
import { lt } from 'drizzle-orm';

export type Schema = Record<string, unknown>;
export type Database<S extends Schema = Record<string, never>> = PgDatabase<
    PostgresJsQueryResultHKT | PgliteQueryResultHKT,
    S
>;

export async function synchronize<S extends Schema>(database: Database<S>, user: typeof User.static) {
    if (database._.fullSchema.users !== users) return;
    const context = actor.getStore();
    if (!context) throw new Error('Missing request context');
    const profile = { name: user.name, email: user.email, avatar: user.avatar ?? '', updatedAt: user.updated_at };
    await database
        .insert(users)
        .values({ id: user.id, ...profile })
        .onConflictDoUpdate({ target: users.id, set: profile, setWhere: lt(users.updatedAt, user.updated_at) });
    context.id = user.id;
}

// Drizzle's PostgreSQL migrator issues CREATE SCHEMA, which requires database-wide CREATE.
async function migrate(client: postgres.Sql, migrationsFolder: string) {
    const migrations = readMigrationFiles({ migrationsFolder });
    await client.begin(async (sql) => {
        await sql`CREATE TABLE IF NOT EXISTS __drizzle_migrations (
            id serial PRIMARY KEY, hash text NOT NULL, created_at bigint
        )`;
        await sql`LOCK TABLE __drizzle_migrations IN EXCLUSIVE MODE`;
        const [latest] = await sql`SELECT max(created_at) AS applied FROM __drizzle_migrations`;
        for (const migration of migrations.filter(({ folderMillis }) => folderMillis > Number(latest.applied))) {
            for (const statement of migration.sql) await sql.unsafe(statement);
            await sql`INSERT INTO __drizzle_migrations (hash, created_at) VALUES (${migration.hash}, ${migration.folderMillis})`;
        }
    });
}

/** Use the Solution's schema for application queries and migration bookkeeping. */
export async function connect<S extends Schema = Record<string, never>>(config: Settings, models?: S) {
    if (config.mode !== 'production') {
        const pglite = await import('drizzle-orm/pglite');
        const migrations = await import('drizzle-orm/pglite/migrator');
        const database = pglite.drizzle<S>(config.mode === 'testing' ? 'memory://' : '.database', { schema: models });
        return {
            database,
            migrate: async (migrationsFolder: string) =>
                await migrations.migrate(database, { migrationsFolder, migrationsSchema: config.schema }),
            close: async () => await database.$client.close()
        };
    }
    const { env, schema } = config;
    const client = postgres({
        host: env.LONGLINK_DATABASE_HOST,
        port: Number(env.LONGLINK_DATABASE_PORT),
        database: env.LONGLINK_DATABASE_NAME,
        username: env.LONGLINK_DATABASE_USERNAME,
        password: env.LONGLINK_DATABASE_PASSWORD,
        ssl: { ca: env.LONGLINK_DATABASE_CERTIFICATE, rejectUnauthorized: true },
        connection: { search_path: `"${schema}"`, timezone: 'UTC' },
        idle_timeout: 20,
        max: 1
    });
    const database = drizzle<S>(client, { schema: models });
    return {
        database,
        migrate: async (migrationsFolder: string) => await migrate(client, migrationsFolder),
        close: async () => await client.end()
    };
}
