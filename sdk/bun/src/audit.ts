import { sql } from 'drizzle-orm';
import { pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { AsyncLocalStorage } from 'node:async_hooks';

export const actor = new AsyncLocalStorage<{ id?: string }>();

export const users = pgTable('users', {
    id: uuid().primaryKey(),
    name: varchar({ length: 255 }).notNull(),
    email: varchar({ length: 254 }).notNull(),
    avatar: varchar({ length: 2048 }).notNull().default(''),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull()
});

function currentUser() {
    return actor.getStore()?.id ?? sql`null`;
}

export const audit = {
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
        .defaultNow()
        .notNull()
        .$onUpdate(() => sql`now()`),
    createdBy: uuid('created_by')
        .references(() => users.id)
        .$defaultFn(currentUser),
    updatedBy: uuid('updated_by')
        .references(() => users.id)
        .$onUpdate(currentUser)
};
