import { docsComponents } from '@xlonglink/core/docs';
import { ConfirmationProvider } from '@xlonglink/core/ui';
import { type ComponentType, lazy, Suspense } from 'react';
import { Link, useOutletContext } from 'react-router';

import { componentDocumentation, viewsUrl } from '@/platform/publications';

const modules = import.meta.glob<{ default: ComponentType<{ components: typeof docsComponents }> }>('./views/*.mdx');
const examples = Object.fromEntries(
    componentDocumentation.map(({ slug }) => [slug, lazy(modules[`./views/${slug}.mdx`])])
);

export default function ViewReference() {
    const entry = useOutletContext<typeof componentDocumentation | (typeof componentDocumentation)[number]>();
    if (Array.isArray(entry)) {
        return (
            <nav aria-label={entry[0].category} className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                {entry.map(({ slug, name }) => (
                    <Link key={slug} to={`${viewsUrl}/${slug}`}>
                        {name}
                    </Link>
                ))}
            </nav>
        );
    }
    const Example = examples[entry.slug];
    return (
        <Suspense>
            <ConfirmationProvider>
                <Example components={docsComponents} />
            </ConfirmationProvider>
        </Suspense>
    );
}
