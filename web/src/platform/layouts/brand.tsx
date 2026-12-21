import { Outlet } from 'react-router';
import type { ReactNode } from 'react';
import { Link } from '@xlonglink/core/ui';
import Platform from '@/components/layouts/platform';

/** Renders the brand-only shell around routed or supplied Platform content. */
export default function Brand({ children }: { children?: ReactNode }) {
    return (
        <Platform
            action={
                <Link href="/docs/" tone="muted" isExternalLink>
                    Documentation
                </Link>
            }
        >
            <meta name="robots" content="noindex, nofollow" />
            {children === undefined ? <Outlet /> : children}
        </Platform>
    );
}
