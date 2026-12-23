import { Badge } from '@xlonglink/core/ui';
import type { z } from 'zod';

import type { zStatus } from '@/lib/generated/platform-api-v1/zod.gen';

export function StatusBadge({ status }: { status: z.output<typeof zStatus> }) {
    if (status === 'running') return null;
    return (
        <Badge variant={status === 'creating' ? 'secondary' : 'destructive'}>
            {status === 'creating' ? 'Creating' : 'Failed'}
        </Badge>
    );
}
