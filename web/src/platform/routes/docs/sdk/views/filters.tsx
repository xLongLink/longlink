import ViewLayout from './view-layout';
import ExampleUrlState from './url-state';
import { Filters } from '@/components/longlink';

export function FiltersExample() {
    return (
        <ExampleUrlState keys={['inventory']}>
            <Filters id="inventory" fields={[{ id: 'city', label: 'City' }]} />
        </ExampleUrlState>
    );
}

export default function FiltersPage() {
    return (
        <ViewLayout
            name="Filters"
            example={{
                title: 'Filter by city',
                preview: <FiltersExample />,
                code: `export default function Example() {\n  return <Filters id="inventory" fields={[{ id: 'city', label: 'City' }]} />;\n}`
            }}
        >
            <p>
                In JSX Views, an explicit <code>id</code> saves the full query tree under that query-string key,
                including operators and nested AND/OR groups. Empty queries remove the parameter. Without an ID,
                persistence remains caller-owned. IDs must be unique and contain 1–64 letters, digits, underscores, or
                hyphens.
            </p>
            <p>
                Shared URLs, reloads, and browser history restore filters. Missing or invalid queries use{' '}
                <code>defaultQuery</code> or an empty query. Controlled filters retain <code>query</code> ownership:
                restoration calls <code>onQueryChange</code> with <code>reason: 'restore'</code>,{' '}
                <code>rule: null</code>, and <code>field: null</code>. An initially missing parameter leaves controlled
                state unchanged.
            </p>
            <p>
                Values must be JSON-safe. Unsupported values keep live state but remove stale URL state. Persistence is
                limited to 8,192 JSON characters, 128 nodes, and eight nesting levels. Filter evaluation remains
                caller-owned.
            </p>
        </ViewLayout>
    );
}
