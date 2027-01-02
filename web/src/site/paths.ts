import { adminPages } from '@/site/admin';

export const sitePaths = [
    '/orgs/{organization}/settings',
    '/user/organizations',
    '/user/settings',
    ...adminPages.map((page) => `/admin/${page.path}`),
    '/login',
    '/auth/register',
    '/auth/verify-email',
    '/auth/forgot-password',
    '/auth/reset-password',
    '/editor'
];
