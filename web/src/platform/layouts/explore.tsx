import { Outlet } from 'react-router';

import { Footer } from '@/components/ui/footer';
import { Navbar } from '@/components/ui/navbar';
import { Page } from '@/components/ui/page';

export default function Explore() {
    return (
        <Page title="Explore | LongLink" description="Browse public solutions on LongLink.">
            <div className="flex min-h-dvh flex-col bg-background">
                <Navbar />
                <main className="mx-auto w-full max-w-[1320px] flex-1 overflow-clip pb-[env(safe-area-inset-bottom,0px)]">
                    <Outlet />
                </main>
                <Footer maxWidth={1272} />
            </div>
        </Page>
    );
}
