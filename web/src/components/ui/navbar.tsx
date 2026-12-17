import type { ReactNode } from 'react';
import { cn } from '@xlonglink/core/utils';
import { useEffect, useState } from 'react';
import { ExternalLink, Menu } from 'lucide-react';
import { Link as RouterLink } from 'react-router';
import { Wordmark } from '@/components/ui/wordmark';
import { Button, buttonVariants } from '@xlonglink/core/ui/button';
import { useMediaQuery } from '@xlonglink/core/ui/use-media-query';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@xlonglink/core/ui/sheet';

const publicLinks = [
    { href: '/solutions/', label: 'Solutions' },
    // Restore /explore/companies/ in the navbar, footer, and sitemap when the directory launches.
    { href: '/docs/', label: 'Documentation' },
    { href: '/pricing/', label: 'Pricing' }
];

/** Renders public navigation at the page's content width. */
export function Navbar({
    maxWidth,
    navigation,
    controls,
    bordered = true,
    fixed = false
}: {
    maxWidth?: number | string;
    navigation?: ReactNode;
    controls?: ReactNode;
    bordered?: boolean;
    fixed?: boolean;
}) {
    const [scrolled, setScrolled] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const isDesktop = useMediaQuery('(min-width: 896px)');

    // Close the mobile drawer when switching to desktop navigation.
    useEffect(() => {
        // oxlint-disable-next-line react/set-state-in-effect -- Synchronize drawer dismissal with the viewport.
        if (isDesktop) setMenuOpen(false);
    }, [isDesktop]);

    // Expand the landing navigation only while the page is at the top.
    useEffect(() => {
        if (!fixed) return;
        const onScroll = () => setScrolled(window.scrollY > 0);
        onScroll();
        window.addEventListener('scroll', onScroll, { passive: true });

        return () => window.removeEventListener('scroll', onScroll);
    }, [fixed]);

    return (
        <header
            className={cn(
                controls ? 'px-4 sm:px-6' : 'px-6',
                bordered && 'border-b',
                fixed
                    ? [
                          'fixed inset-x-0 top-0 z-30',
                          scrolled
                              ? 'border-border bg-background/50 backdrop-blur-sm'
                              : 'border-transparent bg-transparent'
                      ]
                    : 'border-border bg-background'
            )}
        >
            <div className="mx-auto w-full" style={{ maxWidth: maxWidth ?? (fixed && !scrolled ? '100%' : 1000) }}>
                <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                    <nav
                        className={cn('flex w-full flex-wrap items-center py-3', !(fixed && maxWidth) && 'px-2')}
                        aria-label="Main navigation"
                    >
                        <RouterLink
                            to="/"
                            aria-label="LongLink home"
                            className={cn(
                                'flex min-w-fit flex-1 items-center text-inherit no-underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid focus-visible:outline-offset-2',
                                controls && 'w-fit [&_svg]:max-w-[32vw]'
                            )}
                        >
                            <Wordmark />
                        </RouterLink>
                        <div className="ms-auto flex max-w-full items-center justify-end gap-1">
                            {controls}
                            <div className="hidden items-center gap-6 min-[896px]:flex">
                                <PublicLinks />
                            </div>
                            <div className="min-[896px]:hidden">
                                <SheetTrigger
                                    aria-label="Open navigation"
                                    render={<Button variant="ghost" size="icon" type="button" />}
                                >
                                    <Menu aria-hidden="true" size={20} />
                                </SheetTrigger>
                            </div>
                        </div>
                    </nav>
                    <SheetContent className="min-h-0" finalFocus={!isDesktop}>
                        <SheetHeader className="shrink-0 pr-12">
                            <SheetTitle>Navigation</SheetTitle>
                        </SheetHeader>
                        <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-4">
                            <nav aria-label="Public pages" className="flex flex-col gap-4">
                                <PublicLinks mobile onNavigate={() => setMenuOpen(false)} />
                            </nav>
                        </div>
                    </SheetContent>
                </Sheet>
                {navigation}
            </div>
        </header>
    );
}

/** Keeps public destinations and native link gestures identical in both navigation regions. */
function PublicLinks({ mobile = false, onNavigate }: { mobile?: boolean; onNavigate?: () => void }) {
    // Keep shared link states identical while preserving the desktop's muted emphasis.
    const linkClassName = cn(
        'inline-flex items-center gap-0.5 font-sans text-sm leading-(--text-sm--line-height) no-underline hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid focus-visible:outline-offset-2 [&>svg]:size-3 [&>svg]:shrink-0',
        mobile ? 'text-inherit' : 'font-medium text-muted-foreground'
    );

    return (
        <>
            {publicLinks.map((link) => (
                <RouterLink key={link.href} className={linkClassName} to={link.href} onClick={onNavigate}>
                    {link.label}
                </RouterLink>
            ))}
            <a
                className={linkClassName}
                href="https://github.com/xLongLink/longlink"
                target="_blank"
                rel="noopener noreferrer"
                onClick={onNavigate}
            >
                GitHub
                <ExternalLink aria-hidden="true" />
                <span className="sr-only"> (opens in a new tab)</span>
            </a>
            <RouterLink
                className={buttonVariants({ size: mobile ? 'default' : 'sm' })}
                to="/login/"
                onClick={onNavigate}
            >
                Sign In
            </RouterLink>
        </>
    );
}
