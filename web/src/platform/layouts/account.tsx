import { Dashboard } from '@xlonglink/core/layouts';
import { Outlet } from 'react-router';

/** Renders standalone account pages inside the shared content surface. */
export default function Account() {
    return (
        <Dashboard>
            <meta name="robots" content="noindex, nofollow" />
            <Outlet />
        </Dashboard>
    );
}
