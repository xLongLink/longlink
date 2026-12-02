import Publication from './publication';
import { useLocation } from 'react-router';
import { Page } from '@/components/ui/page';
import { PublicationSectionLinks } from './publication-navigation';

const groups = [
    { path: '/explore', label: 'Solutions' },
    { path: '/explore/catalog', label: 'Catalog' },
    { path: '/explore/companies', label: 'Companies' }
];

export default function Explore() {
    const { pathname } = useLocation();
    const normalizedPath = pathname.replace(/\/+$/, '');

    return (
        <Page title="Explore | LongLink" description="Explore LongLink solutions, catalog, and companies.">
            <Publication
                navigation={
                    <PublicationSectionLinks groups={groups} activePath={normalizedPath} label="Explore sections" />
                }
            />
        </Page>
    );
}
