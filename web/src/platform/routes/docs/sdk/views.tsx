import { useOutletContext } from 'react-router';
import { lazy, type ComponentType } from 'react';
import { componentDocumentation } from '@/platform/publications';
import { ConfirmationProvider } from '@/components/longlink/action/confirmation';

const modules = import.meta.glob<{ default: ComponentType }>('./views/*.tsx');
const examples = Object.fromEntries(
    componentDocumentation.map(({ slug }) => [slug, lazy(modules[`./views/${slug}.tsx`])])
);

export default function ViewCategory() {
    const components = useOutletContext<typeof componentDocumentation>();
    return (
        <>
            <aside aria-label="On this page" className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                {components.map(({ slug, label }) => (
                    <a key={slug} href={`#${slug}`}>
                        {label}
                    </a>
                ))}
            </aside>
            <ConfirmationProvider>
                {components.map(({ slug }) => {
                    const Example = examples[slug];
                    return <Example key={slug} />;
                })}
            </ConfirmationProvider>
        </>
    );
}
