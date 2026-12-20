import { useId, useRef } from 'react';
import { Page } from '@/components/ui/page';
import { Footer } from '@/components/ui/footer';
import { Navbar } from '@/components/ui/navbar';
import { Outlet, useLocation } from 'react-router';
import { SkipLink } from '@/components/ui/skip-link';

export default function Explore() {
    const { pathname } = useLocation();
    const mainId = useId();
    const mainRef = useRef<HTMLElement>(null);
    const title = pathname.startsWith('/solutions') ? 'Solutions' : 'Companies';
    return (
        <Page title={`${title} | LongLink`} description={`Browse ${title.toLowerCase()} on LongLink.`}>
            <div className="flex min-h-dvh flex-col bg-background">
                <SkipLink destinationId={mainId} mainRef={mainRef} />
                <Navbar maxWidth="100%" />
                <main
                    id={mainId}
                    ref={mainRef}
                    tabIndex={-1}
                    className="mx-auto w-full max-w-[1320px] flex-1 overflow-clip pb-[env(safe-area-inset-bottom,0px)] outline-none"
                >
                    <Outlet />
                </main>
                <Footer maxWidth={1272} />
            </div>
        </Page>
    );
}
