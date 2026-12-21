import { longlink } from 'longlink';
import { env } from '@/env';
import { schema } from '@/models';
import { projectRoutes } from '@/routes/projects';

await longlink({ env, schema, tabs: [{ path: 'projects.jsx', label: 'Projects' }] })
    .use(projectRoutes)
    .start();
