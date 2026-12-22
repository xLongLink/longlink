import { t } from 'elysia';
import { environment } from 'longlink';

export const env = environment({
    PROJECT_LIMIT: t.Integer({ minimum: 1, maximum: 1000, default: 100, description: 'Maximum projects per request' })
});
