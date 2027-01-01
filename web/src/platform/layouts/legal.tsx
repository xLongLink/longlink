import { Outlet, useLocation } from 'react-router';

import { Page } from '@/components/ui/page';
import { Reader } from '@/platform/layouts/reader';
import { legalPages } from '@/platform/publications';

export default function Legal() {
    const { pathname } = useLocation();
    const path = pathname.replace(/\/+$/u, '').toLowerCase();
    const page = legalPages.find(({ url }) => url === path);
    if (!page) return null;

    return (
        <Page title={`${page.title} | LongLink`} description={page.description}>
            <Reader
                navigation={legalPages}
                currentPath={page.url}
                updated={page.updated}
                edit={`https://github.com/xLongLink/longlink/edit/main/web/src/platform/routes/legal${page.url}.tsx`}
            >
                <Outlet />
            </Reader>
        </Page>
    );
}
