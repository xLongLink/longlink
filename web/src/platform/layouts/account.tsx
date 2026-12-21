import { Outlet } from 'react-router';
import { useLayoutEffect } from 'react';
import { Dashboard } from '@xlonglink/core/layouts';

/** Renders standalone account pages inside the shared content surface. */
export default function Account() {
    useLayoutEffect(() => {
        document.documentElement.classList.add('[scrollbar-gutter:auto]');
        return () => document.documentElement.classList.remove('[scrollbar-gutter:auto]');
    }, []);
    return (
        <Dashboard>
            <meta name="robots" content="noindex, nofollow" />
            <Outlet />
        </Dashboard>
    );
}
