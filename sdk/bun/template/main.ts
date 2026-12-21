import { longlink } from 'longlink';
import { env } from '@/env';
import { projectRoutes } from '@/routes/projects';

await longlink({ env, tabs: [{ path: 'projects.jsx', label: 'Projects' }] })
    .use(projectRoutes)
    .start();
