import { cn } from '@/lib/classes';
import { Menu } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import { Wordmark } from '@/components/ui/wordmark';
import { useMediaQuery } from '@/lib/hooks/use-media-query';
import { Button, Link, Sheet, Stack } from '@xlonglink/core/ui';

const publicLinks = [
    { href: '/solutions/', label: 'Solutions' },
    { href: '/explore/', label: 'Explore' },
    // Restore /explore/companies/ in the navbar, footer, and sitemap when the directory launches.
    { href: '/docs/', label: 'Documentation' },
    { href: '/pricing/', label: 'Pricing' }
];

/** Renders the shared public navigation. */
export function Navbar({
    controls,
    bordered = true,
    fixed = false
}: {
    controls?: ReactNode;
    bordered?: boolean;
    fixed?: boolean;
}) {
    const [scrolled, setScrolled] = useState(false);
    const isDesktop = useMediaQuery('(min-width: 64rem)');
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
                'public-navbar px-4 text-foreground [--primary:var(--foreground)] [--primary-foreground:var(--background)] sm:px-8',
                bordered && (!fixed || scrolled) && 'inset-shadow-[0_-1px_var(--border)]',
                fixed && 'fixed inset-x-0 top-0 z-30',
                fixed ? scrolled && 'bg-background/50 backdrop-blur-sm' : 'bg-background'
            )}
        >
            <nav className="flex w-full items-center py-3" aria-label="Main navigation">
                <RouterLink
                    to="/"
                    aria-label="LongLink home"
                    className="flex w-fit items-center text-inherit no-underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid focus-visible:outline-offset-2 [&_svg]:max-w-[44vw]"
                >
                    <Wordmark />
                </RouterLink>
                <div className="ms-auto flex max-w-full items-center justify-end gap-1">
                    {controls}
                    <div className="hidden items-center gap-6 lg:flex">
                        <PublicLinks />
                    </div>
                    <div className="lg:hidden">{!isDesktop && <MobileMenu />}</div>
                </div>
            </nav>
        </header>
    );
}

/** Keeps public destinations and native link gestures identical in both navigation regions. */
function PublicLinks({ mobile = false, onNavigate }: { mobile?: boolean; onNavigate?: () => void }) {
    const tone = mobile ? undefined : 'muted';

    return (
        <>
            {publicLinks.map((link) => (
                <Link key={link.href} tone={tone} href={link.href} onClick={onNavigate}>
                    {link.label}
                </Link>
            ))}
            <Link tone={tone} href="https://github.com/xLongLink/longlink" isExternalLink onClick={onNavigate}>
                GitHub
            </Link>
            <Link variant="primary" size={mobile ? 'default' : 'sm'} href="/login/" onClick={onNavigate}>
                Sign In
            </Link>
        </>
    );
}

function MobileMenu() {
    const [menuOpen, setMenuOpen] = useState(false);

    return (
        <Sheet
            title="Navigation"
            open={menuOpen}
            onOpenChange={setMenuOpen}
            trigger={
                <Button variant="ghost" size="icon" aria-label="Open navigation">
                    <Menu aria-hidden size={20} />
                </Button>
            }
        >
            <Stack as="nav" aria-label="Public pages" gap={4}>
                <PublicLinks mobile onNavigate={() => setMenuOpen(false)} />
            </Stack>
        </Sheet>
    );
}
