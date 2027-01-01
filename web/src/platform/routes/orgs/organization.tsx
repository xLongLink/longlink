import { useOutletContext } from 'react-router';

import { ApiConfirmationProvider } from '@/components/api';
import type { OrganizationContext } from '@/platform/layouts/organization-access';

import SolutionSettings from './solution-settings';

export default function Organization() {
    const membership = useOutletContext<OrganizationContext>();
    return (
        <ApiConfirmationProvider>
            <title>Organization Solutions | LongLink</title>
            <SolutionSettings membership={membership} browse />
        </ApiConfirmationProvider>
    );
}
