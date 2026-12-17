import { Card } from '@xlonglink/core/ui/card';
import { useState, type ReactNode } from 'react';
import { Switch } from '@xlonglink/core/ui/switch';
import { Stack } from '@xlonglink/core/layout/stack';
import examples from '@xlonglink/core/docs/examples.json';
import { CodeBlock } from '@xlonglink/core/ui/code-block';
import { InlineCode } from '@xlonglink/core/ui/inline-code';
import { componentDocumentation } from '@/platform/publications';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@xlonglink/core/ui/tabs';
import { highlightCode } from '@xlonglink/core/reui/code-block/code-block-highlight';
import viewCatalog from '../../../../../../../sdk/longlink/.static/jsx/components.json';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@xlonglink/core/views/display/table';

type ViewProperty = { name: string; type: string; default?: unknown };

type ViewExample = { title: string; preview: ReactNode };

type ViewLayoutProps = { properties?: ViewProperty[]; relatedComponents?: readonly string[]; children?: ReactNode } & (
    | { name: keyof typeof examples; example: ViewExample }
    | { name: string; example?: never }
);

export function ViewCode({ code, language = 'jsx' }: { code: string; language?: 'jsx' | 'bash' }) {
    return <CodeBlock code={code} language={language} wrap={language === 'bash'} highlight={highlightCode} />;
}

/** Collapses MapLibre's attribution once, after the preview's compact control becomes available. */
function collapseMapAttribution(preview: HTMLDivElement | null) {
    if (!preview) return;

    const collapse = () => {
        const attribution = preview.querySelector<HTMLDetailsElement>(
            'details.maplibregl-ctrl-attrib.maplibregl-compact'
        );
        if (!attribution) return;

        observer.disconnect();
        attribution.open = false;
        attribution.classList.remove('maplibregl-compact-show');
    };

    const observer = new MutationObserver(collapse);
    observer.observe(preview, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    collapse();

    return () => observer.disconnect();
}

/** Keeps an example's showcase mounted while switching between preview and code. */
function ExampleWindow({ example, code, isMap }: { example: ViewExample; code: string; isMap: boolean }) {
    const [showCode, setShowCode] = useState(false);
    const [visible, setVisible] = useState(!isMap);

    function loadMap(element: HTMLDivElement | null) {
        if (!element || visible) return;
        const bounds = element.getBoundingClientRect();
        if (bounds.top <= window.innerHeight && bounds.bottom >= 0) {
            setVisible(true);
            return;
        }
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) setVisible(true);
            },
            { rootMargin: '480px' }
        );
        observer.observe(element);
        return () => observer.disconnect();
    }

    // Bound both modes to the same window with a persistent header and scrollable body.
    return (
        <Card className="py-0" style={{ height: 480 }}>
            <div ref={loadMap} className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
                <div className="shrink-0 border-b border-border bg-card p-2">
                    <Stack direction="horizontal" justify="end" align="center" gap={3} paddingInline={2}>
                        <Switch
                            size="sm"
                            aria-label="Show code"
                            checked={showCode}
                            onCheckedChange={setShowCode}
                            render={<button type="button" />}
                            nativeButton
                        />
                    </Stack>
                </div>
                <div
                    ref={isMap ? collapseMapAttribution : undefined}
                    className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto p-2 data-code:overflow-hidden"
                    data-code={showCode || undefined}
                >
                    <Stack
                        gap={0}
                        className={showCode ? 'hidden' : 'my-auto shrink-0'}
                        align="center"
                        aria-label={`${example.title} preview`}
                    >
                        {visible && example.preview}
                    </Stack>
                    {showCode && (
                        <CodeBlock
                            code={code}
                            language="jsx"
                            framed={false}
                            lineNumbers
                            highlight={highlightCode}
                            frameClassName="h-full min-h-0 bg-transparent"
                            className="h-full"
                        />
                    )}
                </div>
            </div>
        </Card>
    );
}

/** Provides an example and property references for an independently authored View page. */
export default function ViewLayout({ name, properties, relatedComponents, example, children }: ViewLayoutProps) {
    // Resolve navigation metadata for this explicit page.
    const component = componentDocumentation.find((entry) => entry.name === name);

    if (!component) throw new Error(`Missing View documentation: ${name}`);

    const references = [name, ...(relatedComponents ?? [])].map((referenceName) => ({
        name: referenceName,
        component: viewCatalog.components.find((entry) => entry.name === referenceName)
    }));

    // Prepare property tables for the reference tab.
    const groups = new Map<string, ViewProperty[]>();

    for (const reference of references) {
        const referenceProperties =
            reference.component?.properties ?? (reference.name === name ? properties : undefined);
        for (const property of referenceProperties ?? []) {
            const separator = /^[A-Z]/.test(property.name) ? property.name.indexOf('.') : -1;
            const group = separator < 0 ? reference.name : property.name.slice(0, separator);

            const row = { ...property, name: separator < 0 ? property.name : property.name.slice(separator + 1) };

            const properties = groups.get(group);

            if (properties) properties.push(row);
            else groups.set(group, [row]);
        }
    }

    return (
        <section className="min-w-0">
            <h2 id={component.slug}>
                <a href={`#${component.slug}`} className="text-inherit no-underline">
                    {component.label}
                </a>
            </h2>
            <Stack gap={5} data-docs-unstyled="" className="text-base text-foreground">
                <ViewCode
                    code={`longlink docs component ${component.category === 'Hooks' ? 'Hooks' : name}`}
                    language="bash"
                />
                <Tabs key={name} defaultValue="example" className="gap-5">
                    <TabsList variant="line">
                        <TabsTrigger value="example">Example</TabsTrigger>
                        <TabsTrigger value="properties">Properties</TabsTrigger>
                    </TabsList>
                    <TabsContent value="example" className="flex min-w-0 flex-col gap-5">
                        {example && (
                            <ExampleWindow
                                example={example}
                                code={examples[name]}
                                isMap={component.category === 'Maps'}
                            />
                        )}
                        {!example && !children && <p>No standalone example is available for this component.</p>}
                        {children}
                    </TabsContent>
                    <TabsContent value="properties" className="flex flex-col gap-5">
                        {[...groups].map(([group, properties]) => (
                            <div key={group} className="flex flex-col gap-3">
                                {groups.size > 1 && <h3 className="text-sm font-medium">{group}</h3>}
                                <Table aria-label={`${group} properties`} wrap>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead scope="col">Prop</TableHead>
                                            <TableHead scope="col">Type</TableHead>
                                            <TableHead scope="col">Default</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {properties.map((row) => {
                                            const defaultValue = row.default;

                                            return (
                                                <TableRow key={row.name}>
                                                    <TableCell>
                                                        <InlineCode className="whitespace-nowrap">
                                                            {row.name}
                                                        </InlineCode>
                                                    </TableCell>
                                                    <TableCell>
                                                        <InlineCode>{row.type}</InlineCode>
                                                    </TableCell>
                                                    <TableCell>
                                                        {defaultValue === undefined ? (
                                                            '-'
                                                        ) : (
                                                            <InlineCode className="whitespace-nowrap">
                                                                {JSON.stringify(defaultValue)}
                                                            </InlineCode>
                                                        )}
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                            </div>
                        ))}
                    </TabsContent>
                </Tabs>
            </Stack>
        </section>
    );
}
