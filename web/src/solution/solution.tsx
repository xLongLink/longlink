import { Link } from '@/components/ui/link';
import { DevelopmentProfile } from '@/solution/profile';
import { SolutionPage } from '@/views/host/solution-page';
import { PathBreadcrumb } from '@/components/ui/breadcrumbs';

/** Renders an SDK solution from its local view manifest. */
export default function Solution() {
    return (
        <SolutionPage
            action={
                <Link href="https://www.longlink.dev/docs/" isExternalLink>
                    Documentation
                </Link>
            }
            breadcrumb={<PathBreadcrumb />}
            developmentAction={(users) => <DevelopmentProfile users={users} />}
        />
    );
}
