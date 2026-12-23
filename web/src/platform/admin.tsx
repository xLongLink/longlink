import { Breadcrumbs } from '@xlonglink/core/ui';
import { AppWindow, ArrowUpDown, Building2, Users, Wrench } from 'lucide-react';

import { Home, Navigation } from '@/components/ui/navigation';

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

export const adminNavigation = adminPages.map(({ path, label, icon: Icon }) => ({
    type: 'link' as const,
    href: `/admin/${path}`,
    icon: <Icon aria-hidden size={16} />,
    label
}));

export const adminDashboard = {
    sidebarHeader: <Home href="/user/organizations" />,
    navigation: <Navigation tabs={adminNavigation} />,
    breadcrumb: <Breadcrumbs items={[{ label: 'Admin' }]} />
};
