import type { ReactNode } from 'react';
import { appearanceBootstrap } from '@/lib/appearance';
import { AppLoading } from '@/components/layouts/loading';
import { ApiBoundary, ApiProvider } from '@/components/api';
import { CachedAppearanceProvider } from '@/components/appearance';
import { Links, Meta, Outlet, Scripts, ScrollRestoration } from 'react-router';
import '@/index.css';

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

/** Renders the Solution HTML document shell. */
export function Layout({ children }: { children: ReactNode }) {
    return (
        <html lang="en" data-theme-scope="stone" suppressHydrationWarning>
            <head>
                <meta charSet="utf-8" />
                <meta name="viewport" content="width=device-width, initial-scale=1.0" />
                <script>{appearanceBootstrap}</script>
                <meta name="robots" content="noindex, nofollow" />
                <Meta />
                <Links />
                <link rel="icon" href="/favicon.ico" />
                <link rel="icon" href="/favicon.svg?v=2" type="image/svg+xml" sizes="any" />
            </head>
            <body>
                {children}
                <ScrollRestoration />
                <Scripts />
            </body>
        </html>
    );
}

/** Declares metadata for the SDK's static SPA fallback document. */
export const meta = () => [{ title: 'LongLink' }];
