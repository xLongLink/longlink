import { longlink } from 'longlink';
import { env } from '@/env';
import { schema } from '@/models';
import { projectRoutes } from '@/routes/projects';

await longlink({
    env,
    schema,
    assets: 'src/assets',
    tabs: [
        { path: 'models.jsx', label: 'Models', icon: 'chart-no-axes-combined', width: 'wide' },
        { path: 'list.jsx', label: 'List', icon: 'list' },
        { path: 'maps.jsx', label: 'Maps', icon: 'map', width: 'wide' },
        { path: 'items.jsx', label: 'Items', icon: 'list-todo' },
        { path: 'settings.jsx', label: 'Settings', icon: 'settings' },
        { path: 'projects.jsx', label: 'Projects', icon: 'folder' }
    ]
})
    .use(projectRoutes)
    .start();
