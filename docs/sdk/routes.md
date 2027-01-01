# Routes

Define routes with Elysia on Bun.
LongLink supplies the current user, database, and storage in the request context.

Register Elysia plugins in `main.ts`. The `@/` alias points to `src/`.

```typescript
import { t } from 'elysia';
import { longlink } from 'longlink';

import { schema } from '@/models';
import { projectRoutes } from '@/routes/projects';

await longlink({ schema })
    .use(projectRoutes)
    .use((app) =>
        app.get('/api/me', ({ user, status }) => (user ? user.name : status(401, 'Sign in')), {
            response: { 200: t.String(), 401: t.String() }
        })
    )
    .start();
```

## Permissions

LongLink stores route permissions in the Solution image.

| HTTP methods                     | Default roles   |
| -------------------------------- | --------------- |
| `GET`, `HEAD`, `OPTIONS`         | `read`, `write` |
| `POST`, `PUT`, `PATCH`, `DELETE` | `write`         |

Set `roles` to replace the defaults. An empty list grants no roles.
The following route allows only the Solution role `admin`. This role grants no Platform privileges.

Register routes under `/api/`. In development, select a role from the user menu to test access.

```typescript
app.post('/api/invoices/:id/approve', ({ params }) => ({ approved: params.id }), {
    roles: ['admin'],
    params: t.Object({ id: t.Numeric() }),
    response: t.Object({ approved: t.Number() })
});
```

After deployment, [assign Solution roles](../api/solutions.md). Local development uses a test identity.

LongLink checks the caller’s role before running dependencies and handlers, including MCP calls.
Check record and field access in the handler. For example, verify invoice ownership before approval.

## Exceptions

Return a status code and a public error message when a project is missing.

```typescript
return status(404, { detail: 'Project not found' });
```
