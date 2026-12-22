import * as core from '@xlonglink/core/ui';
import { createFilterQuery, type FilterChangeDetails, type FilterQuery, isFilterQueryEmpty } from '@xlonglink/core/ui';
import { type ComponentProps, useRef, useState } from 'react';

import { parseFilterQuery, serializeFilterQuery } from './filter-url';
import { useUrlSelection } from './hooks/use-url-state';

type FiltersProps<Value, Option> = Omit<ComponentProps<typeof core.Filters<Value, Option>>, 'onQueryChange'> & {
    id?: string;
    onQueryChange?: (
        query: FilterQuery<Value>,
        details: FilterChangeDetails<Value, Option> | { reason: 'restore'; rule: null; field: null }
    ) => void;
};

export function Filters<Value = unknown, Option = unknown>({
    id,
    query,
    defaultQuery,
    onQueryChange,
    ...props
}: FiltersProps<Value, Option>) {
    const [internal, setInternal] = useState(() => defaultQuery ?? createFilterQuery<Value>());
    const fallback = useRef(internal);
    const navigation = useUrlSelection(id, (raw, previousId) => {
        if (previousId === undefined && raw === null) return;
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- URL parsing validates the tree and JSON values; Value is caller-defined.
        const restored = (parseFilterQuery(raw) as FilterQuery<Value> | null) ?? fallback.current;
        if (query === undefined) setInternal(restored);
        if (serializeFilterQuery(restored) !== serializeFilterQuery(query ?? internal)) {
            onQueryChange?.(restored, { reason: 'restore', rule: null, field: null });
        }
    });

    if (id === undefined || id === '')
        return <core.Filters {...props} query={query} defaultQuery={defaultQuery} onQueryChange={onQueryChange} />;

    return (
        <core.Filters
            {...props}
            query={query ?? internal}
            onQueryChange={(next, details) => {
                if (query === undefined) setInternal(next);
                navigation?.select(isFilterQueryEmpty(next) ? null : serializeFilterQuery(next));
                onQueryChange?.(next, details);
            }}
        />
    );
}
