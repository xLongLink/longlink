import { zOrganizationTagResponse } from '@/lib/generated/platform-api-v1/zod.gen';

export const tags = [
    { id: '00000000-0000-4000-8000-000000000001', name: 'Purchases', icon: 'tag', kind: 'tag' },
    { id: '00000000-0000-4000-8000-000000000002', name: 'Operations', icon: 'wrench', kind: 'tag' },
    { id: '00000000-0000-4000-8000-000000000003', name: 'All Solutions', icon: 'layers', kind: 'all' }
].map((tag) => zOrganizationTagResponse.parse(tag));
