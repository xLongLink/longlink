import { type ColumnDef, type DataGridFeatures, dataGridFeatures, useTable } from '@xlonglink/core/hooks';
import {
    Button,
    DataGrid,
    DataGridPagination,
    DataGridScrollArea,
    DataGridTable,
    Dialog,
    Frame,
    Heading,
    Icon,
    Input,
    Stack,
    Text
} from '@xlonglink/core/ui';
import { type ComponentType, type ReactNode, useRef } from 'react';

import { useSelection } from '@/lib/hooks/use-selection';

import type { useFilters } from './use-filters';

interface ListingProps<Row extends { id: string }> {
    title: string;
    placeholder: string;
    filters: ReturnType<typeof useFilters>;
    data: { items: Row[]; total: number };
    columns: ColumnDef<DataGridFeatures, Row>[];
    metadata?: {
        title: string;
        details: ComponentType<{ metadata: Row }>;
        footer?: (row: Row, close: () => void) => ReactNode;
    };
    action?: { label: string; dialog: (close: () => void) => ReactNode };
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

function useListingTable<Row extends { id: string }>(
    { columns, metadata, data, filters }: ListingProps<Row>,
    onMetadata: (id: string) => void
) {
    const { pagination, setPagination } = filters;
    const tableColumns = [...columns];
    if (metadata) {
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
    const { title, filters, placeholder, action, metadata, data } = props;
    const [dialog, setDialog, close] = useSelection<{ kind: 'action' } | { kind: 'metadata'; id: string }>();
    const table = useListingTable(props, (id) => setDialog({ kind: 'metadata', id }));
    const row = dialog?.kind === 'metadata' ? data.items.find((item) => item.id === dialog.id) : undefined;
    if (dialog?.kind === 'metadata' && !row) setDialog(null);
    return (
        <Stack gap={2}>
            <title>{`${title} | LongLink`}</title>
            <Stack gap={2} direction="horizontal" justify="between" align="center" wrap="wrap">
                <Heading level={1}>{title}</Heading>
                {action && <Button onClick={() => setDialog({ kind: 'action' })}>{action.label}</Button>}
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
            {dialog?.kind === 'action' && action?.dialog(close)}
            {row && metadata && (
                <Dialog
                    open
                    title={metadata.title}
                    onOpenChange={(open) => {
                        if (!open) close();
                    }}
                    footer={metadata.footer?.(row, close)}
                >
                    <metadata.details metadata={row} />
                </Dialog>
            )}
        </Stack>
    );
}
