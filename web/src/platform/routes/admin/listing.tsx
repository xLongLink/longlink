import { useRef, type ReactNode } from 'react';
import type { useFilters } from './use-filters';
import { useTable, dataGridFeatures, type ColumnDef, type DataGridFeatures } from '@xlonglink/core/hooks';
import {
    Icon,
    Text,
    Frame,
    Input,
    Stack,
    Button,
    Heading,
    DataGrid,
    DataGridTable,
    DataGridPagination,
    DataGridScrollArea
} from '@xlonglink/core/ui';

interface ListingProps<Row extends { id: string }> {
    title: string;
    placeholder: string;
    filters: ReturnType<typeof useFilters>;
    data: { items: Row[]; total: number };
    columns: ColumnDef<DataGridFeatures, Row>[];
    onMetadata?: (id: string) => void;
    action?: ReactNode;
    children?: ReactNode;
}

export type ListingColumns<Row extends { id: string }> = ListingProps<Row>['columns'];

function ListingSearch({
    title,
    filters,
    placeholder
}: Pick<ListingProps<{ id: string }>, 'title' | 'filters' | 'placeholder'>) {
    const { search, setSearch } = filters;
    const input = useRef<HTMLInputElement>(null);
    const searchLabel = `Search ${title.toLowerCase()}`;
    return (
        <Stack direction="horizontal" gap={1} align="center">
            <Input ref={input} aria-label={searchLabel} placeholder={placeholder} value={search} onChange={setSearch} />
            {search !== '' && (
                <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Clear ${searchLabel}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                        setSearch('');
                        input.current?.focus({ preventScroll: true });
                    }}
                >
                    <Icon icon="x" size="sm" />
                </Button>
            )}
        </Stack>
    );
}

function useListingTable<Row extends { id: string }>({ columns, onMetadata, data, filters }: ListingProps<Row>) {
    const { pagination, setPagination } = filters;
    const tableColumns = [...columns];
    if (onMetadata) {
        tableColumns.push({
            id: 'actions',
            header: () => <Text align="end">Actions</Text>,
            cell: ({ row }) => (
                <Stack align="end">
                    <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Metadata"
                        onClick={() => onMetadata(row.original.id)}
                    >
                        <Icon icon="info" size="sm" />
                    </Button>
                </Stack>
            )
        });
    }

    return useTable({
        features: dataGridFeatures,
        data: data.items,
        columns: tableColumns,
        getRowId: (row) => row.id,
        manualPagination: true,
        rowCount: data.total,
        state: { pagination },
        onPaginationChange: setPagination,
        enableSorting: false
    });
}

export function Listing<Row extends { id: string }>(props: ListingProps<Row>) {
    const { title, filters, placeholder, action, children } = props;
    const table = useListingTable(props);
    return (
        <Stack gap={2}>
            <title>{`${title} | LongLink`}</title>
            <Stack gap={2} direction="horizontal" justify="between" align="center" wrap="wrap">
                <Heading level={1}>{title}</Heading>
                {action}
            </Stack>
            <DataGrid
                table={table}
                tableLayout={{ dense: true, headerBackground: false, rowBorder: true }}
                emptyMessage="No data"
            >
                <Frame
                    variant="ghost"
                    dense
                    spacing="sm"
                    padding="none"
                    action={<ListingSearch title={title} filters={filters} placeholder={placeholder} />}
                    footer={<DataGridPagination sizes={[filters.pagination.pageSize]} />}
                >
                    <DataGridScrollArea orientation="horizontal">
                        <DataGridTable />
                    </DataGridScrollArea>
                </Frame>
            </DataGrid>
            {children}
        </Stack>
    );
}
