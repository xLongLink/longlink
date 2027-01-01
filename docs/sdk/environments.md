# Environments

Bun loads `.env` automatically. Define your variables in `src/env.ts`. On first import, `environment()` converts and validates the values and applies defaults.

```typescript
import { t } from 'elysia';
import { environment } from 'longlink';

export const env = environment({
    API_KEY: t.String({ minLength: 1 }),
    TIMEOUT: t.Integer({ minimum: 1, default: 30, description: 'Timeout in seconds' })
});
```

Import `env` in backend modules. Read values inside functions so image builds can inspect the schema without runtime secrets.

```typescript
import { env } from '@/env';

export function requestTimeout() {
    return AbortSignal.timeout(env.TIMEOUT * 1000);
}
```
