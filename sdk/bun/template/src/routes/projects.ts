import { Elysia, t } from "elysia";
import { eq } from "drizzle-orm";
import type { Database } from "@xlonglink/sdk";
import { projects } from "../models/projects";
import { Project, ProjectId, ProjectInput, Missing } from "../schemas/projects";

/** Register the project's list and editing operations. */
export function projectRoutes(database: Database) {
    const router = new Elysia({ prefix: "/api/projects" });
    router.get(
        "",
        async () => {
            return await database.select().from(projects).orderBy(projects.id);
        },
        { response: t.Array(Project) },
    );

    router.post(
        "",
        async ({ body }) => {
            const [project] = await database
                .insert(projects)
                .values({ name: body.name.trim() })
                .returning();
            return project;
        },
        { body: ProjectInput, response: Project },
    );

    router.put(
        "/:id",
        async ({ body, params, status }) => {
            const [project] = await database
                .update(projects)
                .set({ name: body.name.trim() })
                .where(eq(projects.id, params.id))
                .returning();
            if (!project) return status(404, { detail: "Project not found" });
            return project;
        },
        {
            params: ProjectId,
            body: ProjectInput,
            response: { 200: Project, 404: Missing },
        },
    );

    router.delete(
        "/:id",
        async ({ params, status }) => {
            const [project] = await database
                .delete(projects)
                .where(eq(projects.id, params.id))
                .returning();
            if (!project) return status(404, { detail: "Project not found" });
            return project;
        },
        { params: ProjectId, response: { 200: Project, 404: Missing } },
    );
    return router;
}
