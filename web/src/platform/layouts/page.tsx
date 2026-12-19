import { cn } from '@/lib/classes';
import { Footer } from '@/components/ui/footer';
import { Navbar } from '@/components/ui/navbar';
import { marketingPath } from '@/lib/appearance';
import { Outlet, useLocation } from 'react-router';

/** Renders public page chrome around page-specific content. */
export default function Page() {
    const { pathname } = useLocation();
    const isMarketing = marketingPath.test(pathname);
    const isPricing = isMarketing && pathname !== '/';
    const maxWidth = isPricing ? 'var(--pricing-width)' : undefined;

    return (
        <div
            className={cn(
                'flex min-h-screen flex-col',
                isMarketing ? 'bg-black text-white [--primary:var(--foreground)]' : 'bg-background',
                isPricing && '[--pricing-width:var(--container-xl)] lg:[--pricing-width:var(--container-6xl)]'
            )}
        >
            <Navbar fixed={isMarketing} maxWidth={isPricing ? '100%' : undefined} />
            <div className={cn('min-h-0 min-w-0 grow', isPricing && 'px-6')}>
                <Outlet />
            </div>
            <Footer maxWidth={maxWidth} />
        </div>
    );
}
