import { CardLayout } from '@xlonglink/core/layouts';
import { Breadcrumbs, Stack } from '@xlonglink/core/ui';
import { Building2, Settings2 } from 'lucide-react';
import type { ReactNode } from 'react';

import { Home, Navigation } from '@/components/ui/navigation';
import { ProfileMenu } from '@/platform/profile';

const tabs = [
    { href: '/user/organizations', icon: <Building2 aria-hidden size={16} />, label: 'Organizations' },
    { href: '/user/settings', icon: <Settings2 aria-hidden size={16} />, label: 'Settings' }
] as const;

export function UserDashboard({ label, children }: { label: (typeof tabs)[number]['label']; children: ReactNode }) {
    return (
        <CardLayout
            sidebarHeader={<Home href="/user/organizations" />}
            navigation={<Navigation tabs={tabs} />}
            sidebarFooter={<ProfileMenu />}
            breadcrumb={<Breadcrumbs items={[{ label }]} />}
        >
            <Stack fill container={1056} gap={0} padding={2}>
                {children}
            </Stack>
        </CardLayout>
    );
}
