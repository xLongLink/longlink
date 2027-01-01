import type { NavigationGroup } from '@/session';

import { adminPages } from '../admin';
import { organizationGroups, settingsPanel } from '../routes/orgs/navigation';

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
        const base = `/editor/orgs/${encodeURIComponent(id)}`;
        const settings = path === `${base}/settings`;
        const panel = settings ? settingsPanel(hash) : 'browse';
        for (const group of organizationGroups) {
            groups.push({
                label: group.label,
                entries: group.entries.map(([value, label, icon]) => ({
                    label,
                    icon,
                    href: value === 'browse' ? base : `${base}/settings${settings ? search : ''}#${value}`,
                    current: (settings || path === base || path.startsWith(`${base}/solutions/`)) && value === panel
                }))
            });
        }
    }
    const personal = path === '/editor/user/settings';
    groups.push({
        label: 'Personal settings',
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
            entries: adminPages.map(({ path: page, label, icon }) => ({
                label,
                icon,
                href: `/editor/admin/${page}${scope}`,
                current: path === `/editor/admin/${page}`
            }))
        });
    return groups;
}
