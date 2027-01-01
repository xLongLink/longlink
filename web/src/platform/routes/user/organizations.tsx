import { ApiBoundary } from '@/components/api';
import OrganizationManagement from '@/platform/routes/user/organization-management';

/** Lists the current user's organizations and creates new organizations. */
export default function Organizations() {
    return (
        <main data-editor-settings="">
            <title>Organizations | LongLink</title>
            <ApiBoundary>
                <OrganizationManagement />
            </ApiBoundary>
        </main>
    );
}
