import { AppWindow, ArrowUpDown, Building2, Users, Wrench } from 'lucide-react';

export const adminPages = [
    { path: 'users', label: 'Users', icon: Users, load: async () => await import('./routes/admin/users') },
    {
        path: 'solutions',
        label: 'Solutions',
        icon: AppWindow,
        load: async () => await import('./routes/admin/solutions')
    },
    {
        path: 'organizations',
        label: 'Organizations',
        icon: Building2,
        load: async () => await import('./routes/admin/organizations')
    },
    { path: 'compute', label: 'Compute', icon: Wrench, load: async () => await import('./routes/admin/compute') },
    {
        path: 'operations',
        label: 'Operations',
        icon: ArrowUpDown,
        load: async () => await import('./routes/admin/operations')
    }
];

export function adminNavigation(search: string) {
    return adminPages.map(({ path, label, icon: Icon }) => ({
        type: 'link' as const,
        href: `/editor/admin/${path}${search}`,
        icon: <Icon aria-hidden size={16} />,
        label
    }));
}
