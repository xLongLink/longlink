import { pgTable, integer, varchar } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { audit, users } from 'longlink/schema';

export const projects = pgTable('projects', {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    name: varchar({ length: 120 }).notNull(),
    ...audit
});

export const projectRelations = relations(projects, ({ one }) => ({
    creator: one(users, { fields: [projects.createdBy], references: [users.id] }),
    editor: one(users, { fields: [projects.updatedBy], references: [users.id] })
}));
