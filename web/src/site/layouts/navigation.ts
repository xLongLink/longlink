import { adminPages } from '@/site/admin';
import type { SiteRoute } from '@/site/paths';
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
    { path, home, requested, search, hash, connecting, server }: SiteRoute,
    user: { administrator: boolean } | null | undefined,
    organizations: { id: string; name: string }[]
) {
    if (!user) return { id: '', groups: [] };
    if (user.administrator && path.startsWith('/admin/')) {
        const groups = adminPages.map(({ path: page, label, icon }) => ({
            label,
            icon,
            entries: [{ label, icon, href: `/admin/${page}`, current: path === `/admin/${page}` }]
        }));
        return { id: '', groups };
    }
    const id = organizations.find((org) => org.id === requested)?.id ?? '';
    const groups: NavigationGroup[] = [
        {
            label: 'Projects',
            icon: 'folder',
            entries: [
                { label: 'Projects', icon: 'folder', href: editorsPath(id), current: home && !connecting },
                {
                    label: 'Open project',
                    icon: 'add',
                    href: `${editorsPath(id)}#connect`,
                    current: connecting && server === undefined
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
                    current: server !== undefined
                }
            ]
        }
    ];
    if (id) {
        const base = `/orgs/${encodeURIComponent(id)}/settings`;
        const panel = home ? undefined : settingsPanel(hash);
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
    return { id, groups };
}
