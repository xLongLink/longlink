import { Outlet } from 'react-router';

import { Footer } from '@/components/ui/footer';
import { Navbar } from '@/components/ui/navbar';

/** Renders public page chrome around page-specific content. */
export default function Page() {
    return (
        <div data-theme="dark" className="bg-black text-white">
            <Navbar fixed />
            <main className="min-h-screen pb-16 sm:pb-24 [&>[data-section]:first-child]:pt-24 sm:[&>[data-section]:first-child]:pt-32">
                <Outlet />
            </main>
            <Footer maxWidth="var(--container-6xl)" />
        </div>
    );
}
