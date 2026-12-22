import { Breadcrumbs, Link } from '@xlonglink/core/ui';
import { useLocation } from 'react-router';

import { buildBreadcrumbs } from '@/components/ui/breadcrumbs';
import { DevelopmentProfile } from '@/solution/profile';
import { SolutionPage } from '@/views/host/solution-page';

/** Renders an SDK solution from its local view manifest. */
export default function Solution() {
    const { pathname } = useLocation();

    return (
        <SolutionPage
            sidebarFooter={
                <Link href="https://www.longlink.dev/docs/" isExternalLink>
                    Documentation
                </Link>
            }
            breadcrumb={<Breadcrumbs items={buildBreadcrumbs(pathname)} />}
            developmentFooter={(users) => <DevelopmentProfile users={users} />}
        />
    );
}
