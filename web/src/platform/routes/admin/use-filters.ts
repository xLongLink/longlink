import { useDeferredValue, useState } from 'react';
import type { OnChangeFn, PaginationState } from '@tanstack/react-table';

export function useFilters() {
    const pageSize = 25;
    const [filters, setFilters] = useState({ search: '', pageIndex: 0 });
    const { search, pageIndex } = useDeferredValue(filters);
    const suffix = `?page=${pageIndex + 1}&page_size=${pageSize}&search=${encodeURIComponent(search.trim())}`;

    const setSearch = (value: string) => {
        setFilters({ search: value, pageIndex: 0 });
    };

    const setPagination: OnChangeFn<PaginationState> = (updater) => {
        setFilters((current) => ({
            ...current,
            pageIndex:
                typeof updater === 'function'
                    ? updater({ pageIndex: current.pageIndex, pageSize }).pageIndex
                    : updater.pageIndex
        }));
    };

    return {
        search: filters.search,
        pagination: { pageIndex: filters.pageIndex, pageSize },
        suffix,
        setSearch,
        setPagination
    };
}
