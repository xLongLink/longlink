import { Outlet } from 'react-router';

import NotFound from '@/components/layouts/not-found';
import { useAuthenticatedUser } from '@/platform/hooks/use-user';

export default function AdminAccess() {
    const user = useAuthenticatedUser();
    return user.administrator ? <Outlet /> : <NotFound />;
}
