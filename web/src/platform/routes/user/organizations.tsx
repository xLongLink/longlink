import { Dashboard } from '@xlonglink/core/layouts';
import { Breadcrumbs, Stack } from '@xlonglink/core/ui';

import { ApiBoundary } from '@/components/api';
import { Home, Navigation } from '@/components/ui/navigation';
import { ProfileMenu } from '@/platform/profile';

import { userNavigation } from './navigation';
import OrganizationManagement from './organization-management';

/** Lists the current user's organizations and creates new organizations. */
export default function Organizations() {
    return (
        <Dashboard
            sidebarHeader={<Home href="/user/organizations" />}
            navigation={<Navigation tabs={userNavigation} />}
            sidebarFooter={<ProfileMenu />}
            breadcrumb={<Breadcrumbs items={[{ label: 'Organizations' }]} />}
        >
            <title>Organizations | LongLink</title>
            <Stack fill container={1056} gap={0} padding={2}>
                <ApiBoundary>
                    <OrganizationManagement presentation="overview" />
                </ApiBoundary>
            </Stack>
        </Dashboard>
    );
}
