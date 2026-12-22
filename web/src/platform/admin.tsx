import { Breadcrumbs } from '@xlonglink/core/ui';
import { AppWindow, ArrowUpDown, Building2, Users, Wrench } from 'lucide-react';

import { Home, Navigation } from '@/components/ui/navigation';

export const adminNavigation = [
    { type: 'link', href: '/admin/users', icon: <Users aria-hidden size={16} />, label: 'Users' },
    { type: 'link', href: '/admin/solutions', icon: <AppWindow aria-hidden size={16} />, label: 'Solutions' },
    { type: 'link', href: '/admin/organizations', icon: <Building2 aria-hidden size={16} />, label: 'Organizations' },
    { type: 'link', href: '/admin/compute', icon: <Wrench aria-hidden size={16} />, label: 'Compute' },
    { type: 'link', href: '/admin/operations', icon: <ArrowUpDown aria-hidden size={16} />, label: 'Operations' }
] as const;

export const adminDashboard = {
    sidebarHeader: <Home href="/user/organizations" />,
    navigation: <Navigation tabs={adminNavigation} />,
    breadcrumb: <Breadcrumbs items={[{ label: 'Admin' }]} />
};
