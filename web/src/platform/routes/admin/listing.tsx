import { useRef, type ReactNode } from 'react';
import type { useFilters } from './use-filters';
import {
    Icon,
    Text,
    Frame,
    Input,
    Stack,
    Button,
    Heading,
    DataGrid,
    useTable,
    DataGridTable,
    dataGridFeatures,
    DataGridPagination,
    DataGridScrollArea,
    type ColumnDef,
    type DataGridFeatures
} from '@xlonglink/core/views';

type ListingProps<Row extends { id: string }> = {
    title: string;
    placeholder: string;
    filters: ReturnType<typeof useFilters>;
    data: { items: Row[]; total: number };
    columns: ColumnDef<DataGridFeatures, Row>[];
    onMetadata?: (id: string) => void;
    action?: ReactNode;
    children?: ReactNode;
};

export function Listing<Row extends { id: string }>({
    title,
    placeholder,
    filters,
    data,
    columns,
    onMetadata,
    action,
    children
}: ListingProps<Row>) {
    const { search, setSearch, pagination, setPagination } = filters;
    const input = useRef<HTMLInputElement>(null);
    const searchLabel = `Search ${title.toLowerCase()}`;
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

    const table = useTable({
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

    return (
        <Stack gap={4}>
            <title>{`${title} | LongLink`}</title>
            <Stack gap={2} direction="horizontal" justify="between" align="center" wrap="wrap">
                <Heading level={1} size={2}>
                    {title}
                </Heading>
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
                    action={
                        <Stack direction="horizontal" gap={1} align="center">
                            <Input
                                ref={input}
                                aria-label={searchLabel}
                                placeholder={placeholder}
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                            />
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
                    }
                    footer={<DataGridPagination sizes={[pagination.pageSize]} />}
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
