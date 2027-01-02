import { adminPages } from '@/site/admin';
import { organizationGroups, settingsPanel } from '@/site/routes/orgs/navigation';
import type { NavigationGroup } from '@/workbench/browser/session';

export function editorsPath(id: string) {
    return `/?organization=${encodeURIComponent(id)}`;
}

export function accountLinks(path: string, administrator: boolean) {
    const links = [
        {
            label: 'Organizations',
            icon: 'organization',
            href: '/user/organizations',
            current: path === '/user/organizations'
        }
    ];
    if (administrator)
        links.push({
            label: 'Administration',
            icon: 'shield',
            href: '/admin/users',
            current: path.startsWith('/admin/')
        });
    return links;
}

export function navigation(
    id: string,
    user: { administrator: boolean } | null | undefined,
    path: string,
    { search, hash }: Pick<Location, 'search' | 'hash'>,
    organizations: { id: string; name: string }[]
) {
    if (!user) return [];
    if (user.administrator && path.startsWith('/admin/')) {
        return adminPages.map(({ path: page, label, icon }) => ({
            label,
            icon,
            entries: [{ label, icon, href: `/admin/${page}`, current: path === `/admin/${page}` }]
        }));
    }
    const home = path === '/';
    const groups: NavigationGroup[] = [
        {
            label: 'Projects',
            icon: 'folder',
            entries: [
                {
                    label: 'Projects',
                    icon: 'folder',
                    href: editorsPath(id),
                    current: home && !hash.startsWith('#connect')
                },
                {
                    label: 'Open project',
                    icon: 'add',
                    href: `${editorsPath(id)}#connect`,
                    current: home && hash === '#connect'
                }
            ]
        },
        {
            label: 'Servers',
            icon: 'server',
            entries: [
                {
                    label: 'Manage servers',
                    icon: 'add',
                    href: `${editorsPath(id)}#connect/`,
                    current: home && hash.startsWith('#connect/')
                }
            ]
        }
    ];
    if (id) {
        const base = `/orgs/${encodeURIComponent(id)}/settings`;
        const panel = path === base ? settingsPanel(hash) : undefined;
        for (const group of organizationGroups) {
            groups.push({
                label: group.label,
                icon: group.icon,
                entries: group.entries.map(([value, label, icon]) => ({
                    label,
                    icon,
                    href: `${base}${panel ? search : ''}#${value}`,
                    current: value === panel
                }))
            });
        }
    } else {
        groups.push({
            label: 'Organizations',
            icon: 'organization',
            entries: organizations.map((org) => ({
                label: org.name,
                icon: 'organization',
                href: `/orgs/${encodeURIComponent(org.id)}/settings`,
                current: false
            }))
        });
    }
    return groups;
}
