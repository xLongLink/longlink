import { Link } from '@/components/ui/link';
import { Page } from '@/components/ui/page';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import { PathBreadcrumb } from '@/components/ui/breadcrumbs';
import { useEffect, useEffectEvent, type ReactNode } from 'react';
import { Box, Stack, Text, Timestamp, Button, Separator } from '@xlonglink/core/ui';

/** Labels for public article route segments shared with visible breadcrumbs. */
const articleRouteLabels = {
    billing: 'Billing',
    assets: 'Brand assets',
    values: 'Values',
    comunication: 'Communication'
} satisfies Record<string, string>;

export type ArticleMetadata = {
    title: string;
    description: string;
    lastUpdated: string;
    editUrl: string;
    toc: readonly { id: string; label: string; level: number }[];
};

/** Publishes public articles with Home-rooted navigation and optional collection reading order. */
export function PublicArticle({
    article,
    children,
    paths
}: {
    article: ArticleMetadata;
    children: ReactNode;
    paths?: readonly string[];
}) {
    return (
        <Page description={article.description} title={article.title}>
            <Box paddingInline={6}>
                <div className="mx-auto flex max-w-5xl gap-6">
                    <div className="mx-auto min-w-0 max-w-[720px] flex-1">
                        <header>
                            <Box height="4rem" align="center">
                                <PathBreadcrumb labels={articleRouteLabels} root={{ label: 'Home', href: '/' }} />
                            </Box>
                        </header>
                        <article className="space-y-7 py-6 [&_:is(h2,h3,h4,h5,h6):not(dialog_*)]:[margin-block-start:calc(var(--spacing)*8)] [&_p]:opacity-90">
                            {children}
                            <ArticleFooter lastUpdated={article.lastUpdated} editUrl={article.editUrl} paths={paths} />
                        </article>
                    </div>
                    {article.toc.length > 0 ? (
                        <aside
                            className="sticky top-20 mt-22 hidden w-56 flex-none self-start lg:block"
                            aria-label="On this page"
                        >
                            <Stack padding={5}>
                                <h2>
                                    <Text size="sm" weight="semibold">
                                        On this page
                                    </Text>
                                </h2>
                                <nav aria-label="On this page">
                                    <ul className="flex flex-col gap-0.5 border-s-2 border-border">
                                        {article.toc.map((item) => (
                                            <li key={item.id}>
                                                <a
                                                    className="block truncate rounded-lg py-1 ps-3 pe-2 text-sm leading-(--text-sm--line-height) font-normal text-muted-foreground no-underline data-[level=3]:ps-7 data-[level=4]:ps-11 data-[level=5]:ps-12 data-[level=6]:ps-12 hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:outline-offset-2"
                                                    href={`#${encodeURIComponent(item.id)}`}
                                                    data-level={item.level}
                                                >
                                                    {item.label}
                                                </a>
                                            </li>
                                        ))}
                                    </ul>
                                </nav>
                            </Stack>
                        </aside>
                    ) : null}
                </div>
            </Box>
        </Page>
    );
}

const emptyPaths: readonly string[] = [];

/** Renders article metadata and navigation through the collection selected by its caller. */
export function ArticleFooter({
    lastUpdated,
    editUrl,
    paths = emptyPaths
}: {
    lastUpdated: string;
    editUrl?: string;
    paths?: readonly string[];
}) {
    // Resolve adjacent pages only within the caller's reading order.
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const pagePath = pathname.replace(/\/+$/, '') || '/';
    const currentPage = paths.indexOf(pagePath);
    const isCollectionPage = currentPage !== -1;
    const previousPage = currentPage > 0 ? paths[currentPage - 1] : undefined;
    const nextPage = isCollectionPage ? paths.at(currentPage + 1) : undefined;

    // Keep unmodified arrow shortcuts available outside native text-entry controls.
    const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
            return;
        }

        // Leave text-entry controls and sliders available for their native arrow-key behavior.
        if (
            event.target instanceof HTMLElement &&
            event.target.closest('input, textarea, select, [contenteditable="true"], [role="slider"]')
        ) {
            return;
        }

        // Navigate only when the collection has a page in the requested direction.
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        const destination = event.key === 'ArrowLeft' ? previousPage : nextPage;

        if (destination === undefined) {
            return;
        }

        // Match button navigation and let the router restore the reading position.
        event.preventDefault();
        void navigate(`${destination}/`);
    });

    // Scope the document listener to articles that belong to a reading collection.
    useEffect(() => {
        if (!isCollectionPage) {
            return;
        }

        // Release the listener when the article leaves the collection or unmounts.
        document.addEventListener('keydown', handleKeyDown);

        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [isCollectionPage]);

    // Preserve boundary buttons, modification dates, and optional source links.
    return (
        <footer className="pt-8 pb-30">
            <Stack>
                {isCollectionPage ? (
                    <nav aria-label="Article page navigation">
                        <Stack direction="horizontal" align="center" justify="between">
                            {previousPage === undefined ? (
                                <Button disabled variant="secondary" aria-keyshortcuts="ArrowLeft">
                                    <ArrowLeft aria-hidden size={16} />
                                    Previous
                                </Button>
                            ) : (
                                <Link variant="secondary" href={`${previousPage}/`} aria-keyshortcuts="ArrowLeft">
                                    <ArrowLeft aria-hidden size={16} />
                                    Previous
                                </Link>
                            )}
                            {nextPage === undefined ? (
                                <Button disabled variant="secondary" aria-keyshortcuts="ArrowRight">
                                    Next
                                    <ArrowRight aria-hidden size={16} />
                                </Button>
                            ) : (
                                <Link variant="secondary" href={`${nextPage}/`} aria-keyshortcuts="ArrowRight">
                                    Next
                                    <ArrowRight aria-hidden size={16} />
                                </Link>
                            )}
                        </Stack>
                    </nav>
                ) : null}
                <Separator />
                <Stack direction="horizontal" wrap="wrap" align="center" justify="between">
                    <Text size="sm" tone="muted">
                        Last updated: <Timestamp value={lastUpdated} format="date" timeZone="UTC" />
                    </Text>
                    {editUrl ? (
                        <Link href={editUrl} isExternalLink>
                            Edit this page
                        </Link>
                    ) : null}
                </Stack>
            </Stack>
        </footer>
    );
}
