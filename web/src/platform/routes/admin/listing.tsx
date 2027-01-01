import { type ColumnDef, type DataGridFeatures, useTable } from '@xlonglink/core/hooks';
import {
    Button,
    DataGrid,
    DataGridPagination,
    DataGridScrollArea,
    DataGridTable,
    Heading,
    Icon,
    SearchInput,
    Stack,
    Text
} from '@xlonglink/core/ui';
import type { StandardSchemaV1 } from 'ky';
import type { ComponentType } from 'react';

import { ApiConfirmationProvider } from '@/components/api';
import { useApi } from '@/lib/hooks/use-api';
import { useSelection } from '@/lib/hooks/use-selection';
import { type Metadata, MetadataDialog } from '@/platform/routes/admin/metadata';
import { useFilters } from '@/platform/routes/admin/use-filters';

interface ListingProps<Row extends { id: string }> {
    title: string;
    placeholder: string;
    path: string;
    schema: StandardSchemaV1<unknown, { items: Row[]; total: number }>;
    columns: ColumnDef<DataGridFeatures, Row>[];
    metadata?: Metadata<Row>;
    action?: { label: string; dialog: ComponentType<{ onClose: () => void; onSuccess: () => Promise<void> }> };
}

export type ListingColumns<Row extends { id: string }> = ListingProps<Row>['columns'];

export function Listing<Row extends { id: string }>(props: ListingProps<Row>) {
    const { title, placeholder, path, schema, columns, action, metadata } = props;
    const filters = useFilters();
    const [data, invalidate] = useApi(`${path}${filters.suffix}`, schema);
    const [dialog, setDialog, close] = useSelection<{ kind: 'action' } | { kind: 'metadata'; id: string }>();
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
                        onClick={() => setDialog({ kind: 'metadata', id: row.original.id })}
                    >
                        <Icon icon="info" size="sm" />
                    </Button>
                </Stack>
            )
        });
    }

    const table = useTable({
        data: data.items,
        columns: tableColumns,
        getRowId: (row) => row.id,
        manualPagination: true,
        rowCount: data.total,
        state: { pagination },
        onPaginationChange: setPagination,
        enableSorting: false
    });
    const row = dialog?.kind === 'metadata' ? data.items.find((item) => item.id === dialog.id) : undefined;
    if (dialog?.kind === 'metadata' && !row) setDialog(null);
    return (
        <Stack gap={4}>
            <ApiConfirmationProvider>
                <title>{`${title} | LongLink`}</title>
                <Stack gap={2} direction="horizontal" justify="between" align="center" wrap="wrap">
                    <Heading level={1}>{title}</Heading>
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <div className="w-96 max-w-full">
                            <SearchInput
                                aria-label={`Search ${title.toLowerCase()}`}
                                placeholder={placeholder}
                                value={filters.search}
                                onChange={filters.setSearch}
                            />
                        </div>
                        {action && (
                            <Button size="sm" onClick={() => setDialog({ kind: 'action' })}>
                                {action.label}
                            </Button>
                        )}
                    </div>
                </Stack>
                <DataGrid
                    table={table}
                    tableLayout={{ dense: true, headerBackground: false, rowBorder: true }}
                    emptyMessage="No data"
                >
                    <div className="min-w-0 border-y">
                        <DataGridScrollArea orientation="horizontal">
                            <DataGridTable />
                        </DataGridScrollArea>
                    </div>
                    <DataGridPagination sizes={[pagination.pageSize]} />
                </DataGrid>
                {dialog?.kind === 'action' && action && <action.dialog onClose={close} onSuccess={invalidate} />}
                {row && metadata && (
                    <MetadataDialog
                        metadata={metadata}
                        row={row}
                        path={`${path}/${row.id}`}
                        onClose={close}
                        invalidate={invalidate}
                    />
                )}
            </ApiConfirmationProvider>
        </Stack>
    );
}
