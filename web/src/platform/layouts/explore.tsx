import Publication from './publication';
import { useLocation } from 'react-router';
import { Page } from '@/components/ui/page';

export default function Explore() {
    const { pathname } = useLocation();
    const path = pathname.replace(/\/+$/, '');
    const title = path === '/solutions' ? 'Solutions' : path === '/explore/companies' ? 'Companies' : 'Explore';
    return (
        <Page title={`${title} | LongLink`} description="Explore LongLink solutions, catalog, and companies.">
            <Publication navbarMaxWidth="100%" />
        </Page>
    );
}
