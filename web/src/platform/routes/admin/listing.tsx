import { type ColumnDef, type DataGridFeatures, useTable } from '@xlonglink/core/hooks';
import { CardLayout } from '@xlonglink/core/layouts';
import {
    Button,
    DataGrid,
    DataGridPagination,
    DataGridScrollArea,
    DataGridTable,
    Frame,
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
import { adminDashboard } from '@/platform/admin';
import { ProfileMenu } from '@/platform/profile';

import { type Metadata, MetadataDialog } from './metadata';
import { useFilters } from './use-filters';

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
        <CardLayout {...adminDashboard} sidebarFooter={<ProfileMenu />}>
            <Stack fill container={1056} gap={2} padding={2}>
                <ApiConfirmationProvider>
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
                            action={
                                <SearchInput
                                    aria-label={`Search ${title.toLowerCase()}`}
                                    placeholder={placeholder}
                                    value={filters.search}
                                    onChange={filters.setSearch}
                                />
                            }
                            footer={<DataGridPagination sizes={[pagination.pageSize]} />}
                        >
                            <DataGridScrollArea orientation="horizontal">
                                <DataGridTable />
                            </DataGridScrollArea>
                        </Frame>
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
        </CardLayout>
    );
}
