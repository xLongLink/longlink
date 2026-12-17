import Publication from './publication';
import { useLocation } from 'react-router';
import { Page } from '@/components/ui/page';

export default function Explore() {
    const { pathname } = useLocation();
    const title = pathname.startsWith('/solutions') ? 'Solutions' : 'Companies';
    return (
        <Page title={`${title} | LongLink`} description={`Browse ${title.toLowerCase()} on LongLink.`}>
            <Publication navbarMaxWidth="100%" />
        </Page>
    );
}
