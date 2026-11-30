import type { PublicProps } from '../props';
import { useEffect, useRef, useState } from 'react';
import { useUrlState } from '@/lib/hooks/use-url-state';
import * as filters from '@/components/reui/filters/filters';
import { parseFilterQuery, serializeFilterQuery } from '@/lib/filter-url';
import { createFilterQuery, isFilterQueryEmpty } from '@/components/reui/filters/filters-query';
import type { FilterQuery, FilterChangeDetails } from '@/components/reui/filters/filters-types';

type FiltersProps<Value, Option> = Omit<PublicProps<filters.FiltersProps<Value, Option>>, 'onQueryChange'> & {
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
    const navigation = useUrlState(id);
    const [internal, setInternal] = useState(() => defaultQuery ?? createFilterQuery<Value>());
    const fallback = useRef(defaultQuery ?? internal);
    const lastUrl = useRef<{ id: string | undefined; value: string | null } | null>(null);
    const raw = navigation && id ? new URLSearchParams(navigation.search).get(id) : null;
    const ready = Boolean(id && navigation?.keys.includes(id));

    useEffect(() => {
        if (!ready || (lastUrl.current && lastUrl.current.id === id && raw === lastUrl.current.value)) return;
        const initial = lastUrl.current === null;
        lastUrl.current = { id, value: raw };
        if (initial && raw === null) return;
        const restored = (parseFilterQuery(raw) as FilterQuery<Value> | null) ?? fallback.current;
        if (query === undefined) setInternal(restored);
        if (serializeFilterQuery(restored) !== serializeFilterQuery(query ?? internal)) {
            onQueryChange?.(restored, { reason: 'restore', rule: null, field: null });
        }
    }, [ready, id, raw, query, internal, onQueryChange]);

    if (!id)
        return <filters.Filters {...props} query={query} defaultQuery={defaultQuery} onQueryChange={onQueryChange} />;

    return (
        <filters.Filters
            {...props}
            query={query ?? internal}
            onQueryChange={(next, details) => {
                if (query === undefined) setInternal(next);
                if (navigation) {
                    const serialized = isFilterQueryEmpty(next) ? null : serializeFilterQuery(next);
                    lastUrl.current = { id, value: serialized };
                    navigation.select(id, serialized);
                }
                onQueryChange?.(next, details);
            }}
        />
    );
}

export { createFilterQuery, flattenFilterConditions } from '@/components/reui/filters/filters-query';
