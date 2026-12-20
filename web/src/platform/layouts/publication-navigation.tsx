import { Link } from 'react-router';
import { Stack } from '@xlonglink/core/ui';
import type { PublicationPage } from '@/platform/publications';
import { useId, type KeyboardEvent, type ReactNode } from 'react';

const rowClassName =
    'publication-navigation-row flex box-border w-full min-h-8 cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2 py-0 font-[inherit] text-sm leading-(--text-sm--line-height) font-normal text-start text-foreground no-underline hover:bg-muted aria-[current]:bg-muted aria-[current]:font-medium focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid focus-visible:-outline-offset-2 forced-colors:aria-[current]:bg-[Highlight] forced-colors:aria-[current]:text-[HighlightText] [&>span]:min-w-0 [&>span]:flex-1 [&>span]:truncate [&>svg]:flex-none [&>svg]:text-muted-foreground aria-[current]:[&>svg]:text-inherit';

/** Adds optional arrow shortcuts without changing native link activation or Tab order. */
function moveNavigationFocus(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const direction = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];

    if (direction === undefined && event.key !== 'Home' && event.key !== 'End') return;

    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a[href], button')).filter(
        (control) => !control.closest('[hidden], [inert]')
    );

    const target = event.target;

    if (!(target instanceof HTMLElement)) return;
    const index = controls.indexOf(target);

    if (index === -1) return;

    let next;
    if (event.key === 'Home') {
        next = 0;
    } else if (event.key === 'End') {
        next = controls.length - 1;
    } else {
        next = (index + (direction ?? 0) + controls.length) % controls.length;
    }

    event.preventDefault();
    controls[next]?.focus();
}

/** Shares the publication sidebar's density and keyboard navigation across legal and docs. */
export function PublicationNavigation({
    label,
    sections,
    currentPath
}: {
    label: string;
    sections: readonly { title: string; pages: readonly PublicationPage[]; trailingSlash?: boolean }[];
    currentPath: string;
}) {
    return (
        <nav aria-label={label} className="box-border w-full px-6 py-8 lg:w-[260px]" onKeyDown={moveNavigationFocus}>
            {sections.map(({ title, pages, trailingSlash = true }) => (
                <PublicationNavigationSection key={title} title={title}>
                    {pages.map((page) => (
                        <PublicationNavigationItem
                            key={page.path}
                            page={page}
                            currentPath={currentPath}
                            trailingSlash={trailingSlash}
                        />
                    ))}
                </PublicationNavigationSection>
            ))}
        </nav>
    );
}

/** Labels one group of publication links. */
function PublicationNavigationSection({ title, children }: { title: string; children: ReactNode }) {
    const headingId = useId();

    return (
        <Stack as="section" gap={0} paddingBlock={1} aria-labelledby={headingId}>
            <h2
                className="m-0 px-2 py-1 text-sm leading-(--text-sm--line-height) font-semibold text-muted-foreground"
                id={headingId}
            >
                {title}
            </h2>
            <Stack as="section" gap={0.5}>
                {children}
            </Stack>
        </Stack>
    );
}

/** Links to an article or fragment within a publication section. */
function PublicationNavigationItem({
    page,
    currentPath,
    trailingSlash
}: {
    page: PublicationPage;
    currentPath: string;
    trailingSlash: boolean;
}) {
    if (page.children && page.children.length > 0) {
        return (
            <PublicationNavigationSection title={page.label}>
                {page.children.map((child) => (
                    <PublicationNavigationItem
                        key={child.path}
                        page={child}
                        currentPath={currentPath}
                        trailingSlash={trailingSlash}
                    />
                ))}
            </PublicationNavigationSection>
        );
    }

    const selected = currentPath === page.path;

    const [pathname, fragment] = page.path.split('#');
    const to = `${pathname}${trailingSlash ? '/' : ''}${fragment ? `#${fragment}` : ''}`;

    const current = fragment ? 'location' : 'page';

    return (
        <Link className={rowClassName} to={to} aria-current={selected ? current : undefined}>
            <page.icon aria-hidden size={16} />
            <span>{page.label}</span>
        </Link>
    );
}
