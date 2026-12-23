import type { z } from 'zod';

import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';

const resources = {
    cpu: { label: 'CPU', unit: 'vCPU', step: 0.25, scale: 1000 },
    ram: { label: 'RAM', unit: 'MiB', step: 64, scale: 1024 ** 2 },
    storage: { label: 'Storage', unit: 'GiB', step: 1, scale: 1024 ** 3 }
};

function capacity(key: keyof typeof resources, field: keyof typeof schemas.zOrganizationUsageUpdate.shape) {
    const resource = resources[key];
    const { step, scale } = resource;
    const minValue = schemas.zOrganizationUsageUpdate.shape[field].minValue ?? 0;
    const minimum = Math.max(1, Math.ceil(minValue / (scale * step))) * step;
    return { key, field, ...resource, minimum };
}

export const sections = {
    compute: {
        title: 'Compute',
        fields: [capacity('cpu', 'compute_cpu_millicores'), capacity('ram', 'compute_ram_bytes')]
    },
    database: {
        title: 'Database',
        fields: [
            capacity('cpu', 'database_cpu_millicores'),
            capacity('ram', 'database_ram_bytes'),
            capacity('storage', 'database_storage_bytes')
        ]
    },
    storage: { title: 'Storage', fields: [capacity('storage', 'storage_bytes')] }
};

export type OrganizationUsage = z.output<typeof schemas.zOrganizationUsage>;
export type CapacitySection = keyof typeof sections;
