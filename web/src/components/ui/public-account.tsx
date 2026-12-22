import { SidebarMenuButton } from '@xlonglink/core/ui/sidebar';
import { Link } from 'react-router';

import { useCurrentUser } from '@/platform/hooks/use-user';
import { ProfileMenu } from '@/platform/profile';

/** Keeps public pages usable without requiring an account. */
export function PublicAccount() {
    const { data: user } = useCurrentUser();

    if (user) {
        return <ProfileMenu />;
    }

    return (
        <SidebarMenuButton render={<Link to="/login/" />}>
            <span>Sign In</span>
        </SidebarMenuButton>
    );
}
