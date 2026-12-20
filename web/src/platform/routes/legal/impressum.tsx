import { Link } from '@/components/ui/link';
import { Heading, Stack } from '@xlonglink/core/ui';
import { legalPaths } from '@/platform/publications';
import { PublicArticle } from '@/components/layouts/article';

const article = {
    description: 'Read the LongLink legal notice and company information.',
    toc: [
        { id: 'impressum', label: 'Impressum', level: 1 },
        { id: 'company', label: 'Company', level: 2 },
        { id: 'contact', label: 'Contact', level: 2 }
    ],
    lastUpdated: '2026-07-06',
    editUrl: 'https://github.com/xLongLink/longlink/edit/main/web/src/platform/routes/legal/impressum.tsx',
    title: 'Impressum | LongLink'
};

/** Renders the legal notice and company information. */
export default function Impressum() {
    // Keep the legal notice within the shared public shell and legal reading order.
    return (
        <PublicArticle article={article} paths={legalPaths}>
            <div className="flex flex-col gap-5 [&_:is(h1,h2,h3,h4,h5,h6)]:tracking-wide">
                <Heading level={1} id="impressum">
                    Impressum
                </Heading>

                <Stack as="section" gap={3}>
                    <Heading id="company">Company</Heading>
                    <p>LongLink SAGL</p>
                    <p>Company registration number (UID): CHE-150.642.313</p>
                    <p>Legal form: Limited liability company (Sagl)</p>
                </Stack>

                <Stack as="section" gap={3}>
                    <Heading id="contact">Contact</Heading>
                    <p>
                        Email: <Link href="mailto:info@longlink.dev">info@longlink.dev</Link>
                    </p>
                </Stack>
            </div>
        </PublicArticle>
    );
}
