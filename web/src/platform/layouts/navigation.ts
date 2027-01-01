import { adminPages } from '@/platform/admin';
import { organizationGroups, settingsPanel } from '@/platform/routes/orgs/navigation';
import type { NavigationGroup } from '@/session';

export function editorsPath(id: string) {
    return `/editor/?organization=${encodeURIComponent(id)}`;
}

export function navigation(
    id: string,
    user: { administrator: boolean } | null | undefined,
    location: Pick<Location, 'pathname' | 'search' | 'hash'>
) {
    const { pathname, search, hash } = location;
    const path = pathname.replace(/\/$/, '');
    const home = path === '/editor';
    const scope = `?organization=${encodeURIComponent(id)}`;
    const groups: NavigationGroup[] = [
        {
            label: 'Editors',
            icon: 'vm',
            entries: [
                { label: 'Connected editors', icon: 'vm', href: editorsPath(id), current: home && hash !== '#connect' },
                {
                    label: 'New connection',
                    icon: 'add',
                    href: `${editorsPath(id)}#connect`,
                    current: home && hash === '#connect'
                }
            ]
        }
    ];
    if (!user) return groups;
    if (id) {
        const base = `/editor/orgs/${encodeURIComponent(id)}/settings`;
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
    }
    const personal = path === '/editor/user/settings';
    groups.push({
        label: 'Personal settings',
        icon: 'settings-gear',
        entries: [
            {
                label: 'Account',
                icon: 'account',
                href: `/editor/user/settings${scope}`,
                current: personal && hash !== '#connections'
            },
            {
                label: 'Organizations',
                icon: 'organization',
                href: `/editor/user/organizations${scope}`,
                current: path === '/editor/user/organizations'
            },
            {
                label: 'Connected apps',
                icon: 'plug',
                href: `/editor/user/settings${scope}#connections`,
                current: personal && hash === '#connections'
            }
        ]
    });
    if (user.administrator)
        groups.push({
            label: 'Administration',
            icon: 'shield',
            entries: adminPages.map(({ path: page, label, icon }) => ({
                label,
                icon,
                href: `/editor/admin/${page}${scope}`,
                current: path === `/editor/admin/${page}`
            }))
        });
    return groups;
}
