import { DashboardLoading } from '@xlonglink/core/layouts';
import { Outlet } from 'react-router';

import { ApiBoundary } from '@/components/api';
import NotFound from '@/components/layouts/not-found';
import { useAuthenticatedUser } from '@/platform/hooks/use-user';

export default function AdminAccess() {
    const user = useAuthenticatedUser();
    if (!user.administrator) return <NotFound />;
    return (
        <main data-editor-settings="">
            <ApiBoundary fallback={<DashboardLoading label="Loading administration" />}>
                <Outlet />
            </ApiBoundary>
        </main>
    );
}
