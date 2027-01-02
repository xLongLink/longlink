import { adminPages } from '@/site/admin';
import { settingsPanel } from '@/site/routes/orgs/navigation';

export type SiteRoute = ReturnType<typeof resolveRoute>;

export function resolveRoute({ pathname, search, hash }: Pick<Location, 'pathname' | 'search' | 'hash'>) {
    let path = pathname.replace(/\/$/, '') || '/';
    if (path === '/editor') {
        pathname = path = '/';
    } else if (path === '/user/settings' && hash === '#organizations') {
        pathname = path = '/user/organizations';
        hash = '';
    }
    const home = path === '/';
    const editor = home || /^\/(admin|orgs|user)\//.test(path);
    const requested = home
        ? new URLSearchParams(search).get('organization')
        : path.match(/^\/orgs\/([0-9a-f-]{36})\/settings$/i)?.[1];
    const panel = !home && requested ? settingsPanel(hash) : undefined;
    const [action, name] = hash.split('/', 2);
    const connecting = home && action === '#connect';
    const server = connecting ? name : undefined;
    const workspace = home || path === '/user/organizations';
    return { path, pathname, home, workspace, editor, search, hash, requested, panel, connecting, server };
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
