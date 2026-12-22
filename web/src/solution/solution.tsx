import { Link } from '@xlonglink/core/ui';

import { PathBreadcrumb } from '@/components/ui/breadcrumbs';
import { DevelopmentProfile } from '@/solution/profile';
import { SolutionPage } from '@/views/host/solution-page';

/** Renders an SDK solution from its local view manifest. */
export default function Solution() {
    return (
        <SolutionPage
            sidebarFooter={
                <Link href="https://www.longlink.dev/docs/" isExternalLink>
                    Documentation
                </Link>
            }
            breadcrumb={<PathBreadcrumb />}
            developmentFooter={(users) => <DevelopmentProfile users={users} />}
        />
    );
}
