import postgres from "postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import type { Settings } from "./settings";

export type Database = PostgresJsDatabase | PgliteDatabase;

/** Use the Solution's schema for application queries and migration bookkeeping. */
export async function connect(config: Settings) {
    if (config.mode !== "production") {
        const pglite = await import("drizzle-orm/pglite");
        const migrations = await import("drizzle-orm/pglite/migrator");
        const database = pglite.drizzle(
            config.mode === "testing" ? "memory://" : ".database",
        );
        return {
            database,
            migrate: async (migrationsFolder: string) =>
                await migrations.migrate(database, {
                    migrationsFolder,
                    migrationsSchema: config.schema,
                }),
            close: async () => await database.$client.close(),
        };
    }
    const { env, schema } = config;
    const client = postgres({
        host: env.LONGLINK_DATABASE_HOST,
        port: Number(env.LONGLINK_DATABASE_PORT),
        database: env.LONGLINK_DATABASE_NAME,
        username: env.LONGLINK_DATABASE_USERNAME,
        password: env.LONGLINK_DATABASE_PASSWORD,
        ssl: {
            ca: env.LONGLINK_DATABASE_CERTIFICATE,
            rejectUnauthorized: true,
        },
        connection: { search_path: `"${schema}"`, timezone: "UTC" },
        idle_timeout: 20,
        max: 1,
    });
    const database = drizzle(client);
    return {
        database,
        migrate: async (migrationsFolder: string) =>
            await migrate(database, {
                migrationsFolder,
                migrationsSchema: schema,
            }),
        close: async () => await client.end(),
    };
}
