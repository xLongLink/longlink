import { cn } from '@/lib/classes';
import type { ReactNode } from 'react';
import { Link } from '@/components/ui/link';
import { Button } from '@xlonglink/core/ui';
import { useEffect, useState } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { Link as RouterLink } from 'react-router';
import { Wordmark } from '@/components/ui/wordmark';
import { ExternalLink, Menu, X } from 'lucide-react';
import { useMediaQuery } from '@/lib/hooks/use-media-query';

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
                            <Dialog.Root open={menuOpen} onOpenChange={setMenuOpen}>
                                <Dialog.Trigger
                                    render={<Button variant="ghost" size="icon" />}
                                    aria-label="Open navigation"
                                >
                                    <Menu aria-hidden="true" size={20} />
                                </Dialog.Trigger>
                                <Dialog.Portal>
                                    <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20" />
                                    <Dialog.Popup
                                        finalFocus={!isDesktop}
                                        className="fixed inset-y-0 right-0 z-50 w-80 max-w-full overflow-auto overscroll-contain border-l bg-background p-4 shadow-lg"
                                    >
                                        <div className="mb-4 flex items-center justify-between">
                                            <Dialog.Title className="font-semibold">Navigation</Dialog.Title>
                                            <Dialog.Close
                                                aria-label="Close navigation"
                                                render={<Button variant="ghost" size="icon" />}
                                            >
                                                <X aria-hidden="true" />
                                            </Dialog.Close>
                                        </div>
                                        <nav aria-label="Public pages" className="flex flex-col gap-4">
                                            <PublicLinks mobile onNavigate={() => setMenuOpen(false)} />
                                        </nav>
                                    </Dialog.Popup>
                                </Dialog.Portal>
                            </Dialog.Root>
                        </div>
                    </div>
                </nav>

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
            <Link variant="primary" size={mobile ? 'default' : 'sm'} href="/login/" onClick={onNavigate}>
                Sign In
            </Link>
        </>
    );
}
