import { t } from 'elysia';

export const env = t.Object({
    PROJECT_LIMIT: t.Integer({ minimum: 1, maximum: 1000, default: 100, description: 'Maximum projects per request' })
});
