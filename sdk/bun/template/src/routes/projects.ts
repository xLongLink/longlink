import { t } from 'elysia';
import { eq } from 'drizzle-orm';
import type { Solution } from 'longlink';
import type { env } from '@/env';
import { projects, type schema } from '@/models';
import { Project, ProjectId, ProjectInput, Missing } from '@/schemas/projects';

const fields = { id: projects.id, name: projects.name };

/** Register the project's list and editing operations. */
export function projectRoutes(app: Solution<typeof env, typeof schema>) {
    return app.group('/api/projects', (router) => {
        router.get(
            '',
            async ({ database, env }) =>
                await database.query.projects.findMany({
                    columns: { id: true, name: true },
                    orderBy: projects.id,
                    limit: env.PROJECT_LIMIT
                }),
            { response: t.Array(Project) }
        );

        router.post(
            '',
            async ({ body, database }) => {
                const [project] = await database.insert(projects).values({ name: body.name.trim() }).returning(fields);
                return project;
            },
            { body: ProjectInput, response: Project }
        );

        router.put(
            '/:id',
            async ({ body, database, params, status }) => {
                const updated = await database
                    .update(projects)
                    .set({ name: body.name.trim() })
                    .where(eq(projects.id, params.id))
                    .returning(fields);
                if (updated.length === 0) return status(404, { detail: 'Project not found' });
                return updated[0];
            },
            { params: ProjectId, body: ProjectInput, response: { 200: Project, 404: Missing } }
        );

        router.delete(
            '/:id',
            async ({ database, params, status }) => {
                const deleted = await database.delete(projects).where(eq(projects.id, params.id)).returning(fields);
                if (deleted.length === 0) return status(404, { detail: 'Project not found' });
                return deleted[0];
            },
            { roles: ['write'], params: ProjectId, response: { 200: Project, 404: Missing } }
        );
        return router;
    });
}
