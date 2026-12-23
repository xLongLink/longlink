import { type ColumnDef, type DataGridFeatures, dataGridFeatures, useTable } from '@xlonglink/core/hooks';
import { Dashboard } from '@xlonglink/core/layouts';
import {
    Button,
    ConfirmationProvider,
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
import type { StandardSchemaV1 } from 'ky';
import { type ComponentType, useRef } from 'react';

import { useApi } from '@/lib/hooks/use-api';
import { useSelection } from '@/lib/hooks/use-selection';
import { adminDashboard } from '@/platform/admin';
import { ProfileMenu } from '@/platform/profile';

import { DeleteResource } from './delete-resource';
import { useFilters } from './use-filters';

interface ListingProps<Row extends { id: string }> {
    title: string;
    placeholder: string;
    path: string;
    schema: StandardSchemaV1<unknown, { items: Row[]; total: number }>;
    columns: ColumnDef<DataGridFeatures, Row>[];
    metadata?: {
        title: string;
        details: ComponentType<{ metadata: Row }>;
        deletion?: { title: string; description: (row: Row) => string };
    };
    action?: { label: string; dialog: ComponentType<{ onClose: () => void; onSuccess: () => Promise<void> }> };
}

export type ListingColumns<Row extends { id: string }> = ListingProps<Row>['columns'];

function ListingSearch({
    title,
    filters,
    placeholder
}: {
    title: string;
    placeholder: string;
    filters: ReturnType<typeof useFilters>;
}) {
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
    const row = dialog?.kind === 'metadata' ? data.items.find((item) => item.id === dialog.id) : undefined;
    if (dialog?.kind === 'metadata' && !row) setDialog(null);
    return (
        <Dashboard {...adminDashboard} sidebarFooter={<ProfileMenu />}>
            <Stack fill container={1056} gap={2} padding={2}>
                <ConfirmationProvider>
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
                            footer={<DataGridPagination sizes={[pagination.pageSize]} />}
                        >
                            <DataGridScrollArea orientation="horizontal">
                                <DataGridTable />
                            </DataGridScrollArea>
                        </Frame>
                    </DataGrid>
                    {dialog?.kind === 'action' && action && <action.dialog onClose={close} onSuccess={invalidate} />}
                    {row && metadata && (
                        <Dialog
                            open
                            title={metadata.title}
                            onOpenChange={(open) => {
                                if (!open) close();
                            }}
                            footer={
                                metadata.deletion && (
                                    <DeleteResource
                                        title={metadata.deletion.title}
                                        description={metadata.deletion.description(row)}
                                        path={`${path}/${row.id}`}
                                        onClose={close}
                                        invalidate={invalidate}
                                    />
                                )
                            }
                        >
                            <metadata.details metadata={row} />
                        </Dialog>
                    )}
                </ConfirmationProvider>
            </Stack>
        </Dashboard>
    );
}
