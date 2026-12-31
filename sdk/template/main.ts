import { longlink } from 'longlink';
import { schema } from '@/models';
import { projectRoutes, projectView } from '@/routes/projects';

await longlink({ schema, assets: 'src/assets' }).use(projectRoutes).use(projectView).start();
