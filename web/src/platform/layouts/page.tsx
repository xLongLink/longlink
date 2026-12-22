import { Outlet } from 'react-router';

import { Footer } from '@/components/ui/footer';
import { Navbar } from '@/components/ui/navbar';

/** Renders public page chrome around page-specific content. */
export default function Page() {
    return (
        <div
            data-theme="dark"
            className="bg-black text-white [--page-width:var(--container-xl)] lg:[--page-width:var(--container-6xl)]"
        >
            <Navbar fixed />
            <div className="min-h-screen px-6 pt-(--page-top) pb-16 [--page-top:6rem] sm:pb-24 sm:[--page-top:8rem]">
                <div className="mx-auto max-w-(--page-width)">
                    <Outlet />
                </div>
            </div>
            <Footer maxWidth="var(--page-width)" />
        </div>
    );
}
