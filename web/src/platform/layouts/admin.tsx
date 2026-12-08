import { ProfileMenu } from '@/platform/profile';
import { adminNavigation } from '@/platform/admin';
import { Outlet, useLocation } from 'react-router';
import Platform from '@/components/layouts/platform';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import NotFoundLayout from '@/components/layouts/not-found';
import { useAuthenticatedUser } from '@/platform/hooks/use-user';
import { PageContainer } from '@/components/layouts/page-container';
import { ConfirmationProvider } from '@/components/longlink/action/confirmation';

/** Renders authorized administration within the shared application layouts. */
export default function Admin() {
    const user = useAuthenticatedUser();
    const { pathname } = useLocation();

    // Hide administrator routes from regular Platform users.
    if (!user.administrator) {
        return <NotFoundLayout />;
    }

    return (
        <Platform
            action={<ProfileMenu />}
            homeHref="/user/organizations"
            breadcrumb={<Breadcrumbs items={[{ label: 'Admin' }]} />}
            tabs={adminNavigation.map(({ icon: Icon, ...tab }) => ({
                ...tab,
                icon: <Icon aria-hidden="true" size={16} />
            }))}
        >
            <PageContainer gap={8}>
                <ConfirmationProvider key={pathname}>
                    <Outlet />
                </ConfirmationProvider>
            </PageContainer>
        </Platform>
    );
}
