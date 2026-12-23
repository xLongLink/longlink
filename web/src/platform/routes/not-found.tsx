import { CardLayout } from '@xlonglink/core/layouts';
import { Link } from '@xlonglink/core/ui';

import NotFound from '@/components/layouts/not-found';
import { Home } from '@/components/ui/navigation';

export default function NotFoundPage() {
    return (
        <CardLayout
            sidebarHeader={<Home />}
            sidebarFooter={
                <Link href="/docs/" isExternalLink>
                    Documentation
                </Link>
            }
        >
            <NotFound />
        </CardLayout>
    );
}
