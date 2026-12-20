import type { ReactNode } from 'react';
import { Stack } from '@xlonglink/core/ui';
import { Link, useLocation } from 'react-router';

export function SettingsLayout({ navigation, children }: { navigation: ReactNode; children: ReactNode }) {
    return (
        <div className="grid min-w-0 grid-cols-[260px_minmax(0,1fr)] items-start max-[47.999rem]:grid-cols-[minmax(0,1fr)] max-[47.999rem]:gap-6">
            <nav aria-label="Settings sections" className="flex min-w-0 flex-col gap-0.5 pe-4">
                {navigation}
            </nav>
            <Stack>{children}</Stack>
        </div>
    );
}

export function SettingsLink({ id, active, children }: { id: string; active: string; children: ReactNode }) {
    const location = useLocation();

    return (
        <Link
            to={`${location.pathname}${location.search}#${id}`}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium hover:bg-accent aria-current:bg-secondary"
            aria-current={active === id ? 'location' : undefined}
        >
            {children}
        </Link>
    );
}
