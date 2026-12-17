import { Footer } from '@/components/ui/footer';
import { Navbar } from '@/components/ui/navbar';
import { Outlet, useLocation } from 'react-router';
import { SkipLink } from '@/components/ui/skip-link';
import { useMediaQuery } from '@xlonglink/core/ui/use-media-query';
import { useId, useRef, type ReactElement, type ReactNode } from 'react';
import { MobilePublicationNavigation } from './mobile-publication-navigation';
import { ConfirmationProvider } from '@xlonglink/core/views/action/confirmation';

/** Shares public publication chrome while leaving sidebar content with its caller. */
export default function Publication({
    navigation,
    navbarMaxWidth = 1272,
    sideNav,
    className = ''
}: {
    navigation?: ReactNode;
    navbarMaxWidth?: number | string;
    sideNav?: ReactElement;
    className?: string;
}) {
    const isMobile = useMediaQuery('(width < 1024px)');
    const { pathname } = useLocation();
    const mainId = useId();
    const mainRef = useRef<HTMLElement>(null);

    return (
        <section className="flex min-h-dvh flex-col bg-background">
            <Navbar maxWidth={navbarMaxWidth} navigation={navigation} />
            <section
                className={`relative mx-auto flex min-h-0 w-full max-w-[1320px] flex-1 flex-col overflow-clip bg-background ${className}`}
            >
                <SkipLink
                    className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-[9999] focus:bg-surface focus:px-4 focus:py-2 focus:font-semibold focus:whitespace-nowrap focus:text-primary focus:no-underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid focus-visible:outline-offset-2"
                    destinationId={mainId}
                    mainRef={mainRef}
                />
                {sideNav && isMobile && <MobilePublicationNavigation>{sideNav}</MobilePublicationNavigation>}
                <section className="flex min-h-0 min-w-0 flex-1">
                    {sideNav && !isMobile && (
                        <aside className="publication-sidebar sticky top-0 flex h-dvh flex-none flex-col overflow-clip bg-inherit">
                            <section className="flex-1 overflow-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                                {sideNav}
                            </section>
                        </aside>
                    )}
                    <main
                        className={`min-h-0 min-w-0 flex-1 overflow-clip pb-[env(safe-area-inset-bottom,0px)] outline-none ${sideNav ? 'bg-card text-card-foreground' : 'bg-background text-foreground'}`}
                        id={mainId}
                        ref={mainRef}
                        tabIndex={-1}
                    >
                        <ConfirmationProvider key={pathname}>
                            <Outlet />
                        </ConfirmationProvider>
                    </main>
                </section>
            </section>
            <Footer maxWidth={1272} />
        </section>
    );
}
