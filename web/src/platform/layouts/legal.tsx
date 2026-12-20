import { Page } from '@/components/ui/page';
import { Navbar } from '@/components/ui/navbar';
import { DocsLayout } from '@xlonglink/core/docs';
import { legalPages } from '@/platform/publications';
import { Link, Outlet, useLocation } from 'react-router';

export default function Legal() {
    const { pathname } = useLocation();
    const path = pathname.replace(/\/+$/, '').toLowerCase();
    const page = legalPages.find(({ url }) => url === path);
    if (!page) return null;

    return (
        <Page title={`${page.title} | LongLink`} description={page.description}>
            <DocsLayout
                navigation={legalPages}
                link={Link}
                renderHeader={(controls) => <Navbar maxWidth="100%" bordered={false} controls={controls} />}
                currentPath={page.url}
                updated={page.updated}
                edit={`https://github.com/xLongLink/longlink/edit/main/web/src/platform/routes/legal${page.url}.tsx`}
            >
                <Outlet />
            </DocsLayout>
        </Page>
    );
}
