import { adminPages } from '@/site/admin';

export type SiteRoute = ReturnType<typeof resolveRoute>;

export function resolveRoute({ pathname, search, hash }: Pick<Location, 'pathname' | 'search' | 'hash'>) {
    const path = pathname.replace(/\/$/, '') || '/';
    const home = path === '/';
    const requested = home
        ? new URLSearchParams(search).get('organization')
        : path.match(/^\/orgs\/([0-9a-f-]{36})\/settings$/i)?.[1];
    const [action, name] = hash.split('/', 2);
    const connecting = home && action === '#connect';
    const server = connecting ? name : undefined;
    return { path, home, search, hash, requested, connecting, server };
}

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
