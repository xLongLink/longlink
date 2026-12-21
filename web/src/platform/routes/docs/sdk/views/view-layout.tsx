import { Tabs } from '@/views';
import { useState, type ReactNode } from 'react';
import { Snippet } from '@/components/ui/snippet';
import { componentDocumentation } from '@/platform/publications';
import viewCatalog from '../../../../../../../sdk/shared/jsx/components.json';
import {
    Box,
    Frame,
    Stack,
    Text,
    Switch,
    InlineCode,
    Table,
    TableHeader,
    TableBody,
    TableRow,
    TableHead,
    TableCell
} from '@xlonglink/core/ui';

interface ViewProperty {
    name: string;
    type: string;
    default?: unknown;
}

interface ViewLayoutProps {
    name: string;
    properties?: ViewProperty[];
    relatedComponents?: readonly string[];
    children: ReactNode;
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

interface ExampleWindowProps {
    title: string;
    preview: ReactNode;
    isMap?: boolean;
    children: ReactNode;
}

/** Keeps an example's showcase mounted while switching between preview and code. */
export function ExampleWindow({ title, preview, isMap = false, children }: ExampleWindowProps) {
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
        <div ref={loadMap}>
            <Frame
                padding="none"
                action={<Switch size="sm" aria-label="Show code" value={showCode} onChange={setShowCode} />}
            >
                <div ref={isMap ? collapseMapAttribution : undefined}>
                    <Box height="27rem" overflow="auto" padding={2}>
                        <Box
                            hidden={showCode}
                            minHeight="100%"
                            align="center"
                            justify="center"
                            aria-label={`${title} preview`}
                        >
                            {visible && preview}
                        </Box>
                        {showCode && children}
                    </Box>
                </div>
            </Frame>
        </div>
    );
}

/** Provides an example and property references for an independently authored View page. */
export default function ViewLayout({ name, properties, relatedComponents, children }: ViewLayoutProps) {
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
            const separator = /^[A-Z]/u.test(property.name) ? property.name.indexOf('.') : -1;
            const group = separator < 0 ? reference.name : property.name.slice(0, separator);

            const row = { ...property, name: separator < 0 ? property.name : property.name.slice(separator + 1) };

            const rows = groups.get(group);

            if (rows) rows.push(row);
            else groups.set(group, [row]);
        }
    }

    return (
        <Stack as="section" gap={0}>
            <h2 id={component.slug}>
                <a href={`#${component.slug}`} className="text-inherit no-underline">
                    {component.label}
                </a>
            </h2>
            <div className="docs-view">
                <Stack gap={5}>
                    <Snippet
                        code={`longlink docs component ${component.category === 'Hooks' ? 'Hooks' : name}`}
                        language="bash"
                        wrap
                    />
                    <Tabs
                        key={name}
                        variant="line"
                        items={[
                            {
                                value: 'example',
                                label: 'Example',
                                content: (
                                    <Stack gap={5} paddingBlock={3}>
                                        {children}
                                    </Stack>
                                )
                            },
                            {
                                value: 'properties',
                                label: 'Properties',
                                content: (
                                    <Stack gap={5} paddingBlock={3}>
                                        {[...groups].map(([group, rows]) => (
                                            <Stack key={group}>
                                                {groups.size > 1 && (
                                                    <h3>
                                                        <Text size="sm" weight="medium">
                                                            {group}
                                                        </Text>
                                                    </h3>
                                                )}
                                                <Table aria-label={`${group} properties`} wrap>
                                                    <TableHeader>
                                                        <TableRow>
                                                            <TableHead scope="col">Prop</TableHead>
                                                            <TableHead scope="col">Type</TableHead>
                                                            <TableHead scope="col">Default</TableHead>
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        {rows.map((row) => {
                                                            const defaultValue = row.default;

                                                            return (
                                                                <TableRow key={row.name}>
                                                                    <TableCell>
                                                                        <InlineCode>{row.name}</InlineCode>
                                                                    </TableCell>
                                                                    <TableCell>
                                                                        <InlineCode>{row.type}</InlineCode>
                                                                    </TableCell>
                                                                    <TableCell>
                                                                        {defaultValue === undefined ? (
                                                                            '-'
                                                                        ) : (
                                                                            <InlineCode>
                                                                                {JSON.stringify(defaultValue)}
                                                                            </InlineCode>
                                                                        )}
                                                                    </TableCell>
                                                                </TableRow>
                                                            );
                                                        })}
                                                    </TableBody>
                                                </Table>
                                            </Stack>
                                        ))}
                                    </Stack>
                                )
                            }
                        ]}
                    />
                </Stack>
            </div>
        </Stack>
    );
}
