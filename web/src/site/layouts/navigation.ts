import { adminPages } from '@/site/admin';
import { organizationGroups, settingsPanel } from '@/site/routes/orgs/navigation';
import type { NavigationGroup } from '@/workbench/browser/session';

export function editorsPath(id: string) {
    return `/?organization=${encodeURIComponent(id)}`;
}

export function navigation(
    id: string,
    user: { administrator: boolean } | null | undefined,
    location: Pick<Location, 'pathname' | 'search' | 'hash'>
) {
    const { pathname, search, hash } = location;
    const path = pathname.replace(/\/$/, '');
    const home = pathname === '/';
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
    if (!user) return [];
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
    }
    groups.push({
        label: 'Personal settings',
        icon: 'settings-gear',
        entries: [
            { label: 'Account', icon: 'account', href: `/user/settings${scope}`, current: path === '/user/settings' },
            {
                label: 'Organizations',
                icon: 'organization',
                href: `/user/organizations${scope}`,
                current: path === '/user/organizations'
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
                href: `/admin/${page}${scope}`,
                current: path === `/admin/${page}`
            }))
        });
    return groups;
}
