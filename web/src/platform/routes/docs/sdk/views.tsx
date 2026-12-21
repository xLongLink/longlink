import { useOutletContext } from 'react-router';
import { docsComponents } from '@xlonglink/core/docs';
import { lazy, Suspense, type ComponentType } from 'react';
import { componentDocumentation } from '@/platform/publications';
import { ConfirmationProvider, Stack } from '@xlonglink/core/ui';

const modules = import.meta.glob<{ default: ComponentType<{ components: typeof docsComponents }> }>('./views/*.mdx');
const examples = Object.fromEntries(
    componentDocumentation.map(({ slug }) => [slug, lazy(modules[`./views/${slug}.mdx`])])
);

export default function ViewCategory() {
    const components = useOutletContext<typeof componentDocumentation>();
    return (
        <>
            <Stack as="nav" aria-label="On this page" direction="horizontal" wrap="wrap" gap={3}>
                {components.map(({ slug, label }) => (
                    <a key={slug} href={`#${slug}`}>
                        {label}
                    </a>
                ))}
            </Stack>
            <Suspense>
                <ConfirmationProvider>
                    {components.map(({ slug }) => {
                        const Example = examples[slug];
                        return <Example key={slug} components={docsComponents} />;
                    })}
                </ConfirmationProvider>
            </Suspense>
        </>
    );
}
