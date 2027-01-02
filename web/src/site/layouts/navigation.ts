import { adminPages } from '@/site/admin';
import type { SiteRoute } from '@/site/paths';
import { organizationGroups } from '@/site/routes/orgs/navigation';

export interface NavigationGroup {
    kind: 'admin' | 'projects' | 'servers' | 'organizations' | 'people' | 'links';
    label: string;
    icon: string;
    entries: { label: string; href: string; icon: string; current: boolean }[];
}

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
    { path, home, requested, search, panel, connecting, server }: SiteRoute,
    user: { administrator: boolean } | null | undefined,
    organizations: { id: string; name: string }[]
) {
    if (!user) return { id: '', groups: [] };
    if (user.administrator && path.startsWith('/admin/')) {
        const groups = adminPages.map<NavigationGroup>(({ path: page, label, icon }) => ({
            kind: 'admin',
            label,
            icon,
            entries: [{ label, icon, href: `/admin/${page}`, current: path === `/admin/${page}` }]
        }));
        return { id: '', groups };
    }
    const id = organizations.find((org) => org.id === requested)?.id ?? '';
    const groups: NavigationGroup[] = [
        {
            kind: 'projects',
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
            kind: 'servers',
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
        for (const group of organizationGroups) {
            groups.push({
                kind: group.entries[0][0] === 'members' ? 'people' : 'links',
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
            kind: 'organizations',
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
