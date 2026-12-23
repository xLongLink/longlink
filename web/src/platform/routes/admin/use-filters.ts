import { useDeferredValue, useState } from 'react';

const initialPagination = { pageIndex: 0, pageSize: 25 };

export function useFilters() {
    const [search, setSearchText] = useState('');
    const [pagination, setPagination] = useState(initialPagination);
    const suffix = useDeferredValue(
        `?page=${pagination.pageIndex + 1}&page_size=${pagination.pageSize}&search=${encodeURIComponent(search.trim())}`
    );

    function setSearch(value: string) {
        setSearchText(value);
        setPagination(initialPagination);
    }

    return { search, pagination, suffix, setSearch, setPagination };
}
