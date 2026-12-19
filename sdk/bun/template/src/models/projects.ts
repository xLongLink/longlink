import { pgTable, integer, varchar } from "drizzle-orm/pg-core";

export const projects = pgTable("projects", {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    name: varchar({ length: 120 }).notNull(),
});
