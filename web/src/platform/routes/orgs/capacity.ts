import type { z } from 'zod';

import type * as schemas from '@/lib/generated/platform-api-v1/zod.gen';

export const resources = [
    { key: 'cpu', label: 'CPU', unit: 'vCPU', step: 0.25, scale: 1000 },
    { key: 'ram', label: 'RAM', unit: 'MiB', step: 64, scale: 1024 ** 2 },
    { key: 'storage', label: 'Storage', unit: 'GiB', step: 1, scale: 1024 ** 3 }
] as const;

export const sections = {
    compute: { title: 'Compute', fields: { cpu: 'compute_cpu_millicores', ram: 'compute_ram_bytes' } },
    database: {
        title: 'Database',
        fields: { cpu: 'database_cpu_millicores', ram: 'database_ram_bytes', storage: 'database_storage_bytes' }
    },
    storage: { title: 'Storage', fields: { storage: 'storage_bytes' } }
} as const;

export type ResourceKey = (typeof resources)[number]['key'];
export type OrganizationUsage = z.output<typeof schemas.zOrganizationUsage>;
export type CapacitySection = keyof typeof sections;
export type CapacityField = keyof z.output<typeof schemas.zOrganizationUsageUpdate>;
