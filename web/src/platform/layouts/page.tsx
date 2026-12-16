import { cn } from 'cn';
import { Footer } from '@/components/ui/footer';
import { Navbar } from '@/components/ui/navbar';
import { marketingPath } from '@/lib/appearance';
import { Outlet, useLocation } from 'react-router';
import { Stack } from '@/components/longlink/layout/stack';

/** Renders public page chrome around page-specific content. */
export default function Page() {
    const { pathname } = useLocation();
    const isMarketing = marketingPath.test(pathname);
    const isPricing = isMarketing && pathname !== '/';
    const maxWidth = isPricing ? 'var(--pricing-width)' : undefined;

    return (
        <Stack
            gap={0}
            className={cn(
                'min-h-screen',
                isMarketing
                    ? 'bg-black text-white'
                    : 'bg-background [--background:light-dark(#fff,var(--card))] [--surface:var(--background)]',
                isPricing && '[--pricing-width:var(--container-xl)] lg:[--pricing-width:var(--container-6xl)]'
            )}
        >
            <Navbar fixed={isMarketing} maxWidth={maxWidth} />
            <div className={cn('min-h-0 min-w-0 grow', isPricing && 'px-6')}>
                <Outlet />
            </div>
            <Footer maxWidth={maxWidth} />
        </Stack>
    );
}
