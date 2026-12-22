import { Outlet } from 'react-router';

import { ApiBoundary, ApiProvider } from '@/components/api';
import { CachedAppearanceProvider } from '@/components/appearance';
import { AppLoading } from '@/components/layouts/loading';

/** Shows the themed loading state while the initial route modules load. */
export function HydrateFallback() {
    // The document's startup theme styles the fallback before providers mount.
    return <AppLoading label="Loading solution" />;
}

/** Provides isolated runtime state around the active Solution route. */
export default function SolutionRoot() {
    // Keep theme and API ownership around the active route.
    return (
        <CachedAppearanceProvider>
            <ApiProvider platformSession={false}>
                <ApiBoundary fallback={<HydrateFallback />}>
                    <Outlet />
                </ApiBoundary>
            </ApiProvider>
        </CachedAppearanceProvider>
    );
}
