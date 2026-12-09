import ViewLayout from './view-layout';
import { useMemo, useState } from 'react';
import {
    Box,
    Input,
    Stack,
    Frame,
    useTable,
    dataGridFeatures,
    type DataGridFeatures,
    type ColumnDef,
    DataGrid,
    DataGridTable,
    DataGridColumnHeader,
    DataGridPagination,
    DataGridScrollArea,
    DataGridTableRowSelect,
    DataGridTableRowSelectAll
} from '@/components/longlink';

const files = Array.from({ length: 32 }, (_, index) => ({
    id: `document-${index + 1}`,
    name: `document-${index + 1}.${index % 2 === 0 ? 'pdf' : 'csv'}`,
    type: index % 2 === 0 ? 'PDF' : 'CSV'
}));

const columns: ColumnDef<DataGridFeatures, (typeof files)[number]>[] = [
    {
        id: 'selection',
        header: () => <DataGridTableRowSelectAll />,
        cell: ({ row }) => <DataGridTableRowSelect row={row} />,
        enableSorting: false
    },
    { accessorKey: 'name', header: ({ column }) => <DataGridColumnHeader column={column} title="File" /> },
    { accessorKey: 'type', header: ({ column }) => <DataGridColumnHeader column={column} title="Type" /> }
];

/** Documents the LongLink grid and its table-state companion components. */
export default function DataGridPage() {
    return (
        <ViewLayout
            name="DataGrid"
            example={{
                title: 'Filtering, sorting, and pagination',
                preview: <DataGridExample />,
                code: `const files = Array.from({ length: 32 }, (_, index) => ({
  id: \`document-\${index + 1}\`,
  name: \`document-\${index + 1}.\${index % 2 === 0 ? 'pdf' : 'csv'}\`,
  type: index % 2 === 0 ? 'PDF' : 'CSV',
}));

const columns = [
  {
    id: 'selection',
    header: () => <DataGridTableRowSelectAll />,
    cell: ({ row }) => <DataGridTableRowSelect row={row} />,
    enableSorting: false,
  },
  {
    accessorKey: 'name',
    header: ({ column }) => <DataGridColumnHeader column={column} title="File" />,
  },
  {
    accessorKey: 'type',
    header: ({ column }) => <DataGridColumnHeader column={column} title="Type" />,
  },
];

function Example() {
  const [search, setSearch] = useState('');
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 });
  const term = search.trim().toLowerCase();
  const data = useMemo(() => files.filter((file) => file.name.includes(term)), [term]);
  const table = useTable({
    features: dataGridFeatures,
    data,
    columns,
    getRowId: (file) => file.id,
    enableRowSelection: true,
    state: { pagination },
    onPaginationChange: setPagination,
    autoResetPageIndex: true,
  });

  return (
    <Box width="100%" maxWidth={640}>
      <Stack gap={3}>
        <Input
          aria-label="Search files"
          placeholder="Search files"
          value={search}
          onChange={(event) => {
            setSearch(event.currentTarget.value);
            setPagination((current) => ({ ...current, pageIndex: 0 }));
          }}
        />
        <DataGrid
          table={table}
          tableLayout={{ rowBorder: true, width: 'auto' }}
          emptyMessage="No files"
        >
          <Frame padding="none" footer={<DataGridPagination sizes={[10, 25, 50]} />}>
            <DataGridScrollArea orientation="horizontal">
              <DataGridTable />
            </DataGridScrollArea>
          </Frame>
        </DataGrid>
      </Stack>
    </Box>
  );
}`
            }}
        />
    );
}

/** Keeps selection on stable file IDs while table sorting and pagination change. */
export function DataGridExample() {
    const [search, setSearch] = useState('');
    const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 });
    const term = search.trim().toLowerCase();
    const data = useMemo(() => files.filter((file) => file.name.includes(term)), [term]);
    const table = useTable({
        features: dataGridFeatures,
        data,
        columns,
        getRowId: (file) => file.id,
        enableRowSelection: true,
        state: { pagination },
        onPaginationChange: setPagination,
        autoResetPageIndex: true
    });

    return (
        <Box width="100%" maxWidth={640}>
            <Stack gap={3}>
                <Input
                    aria-label="Search files"
                    placeholder="Search files"
                    value={search}
                    onChange={(event) => {
                        setSearch(event.currentTarget.value);
                        setPagination((current) => ({ ...current, pageIndex: 0 }));
                    }}
                />
                <DataGrid table={table} tableLayout={{ rowBorder: true, width: 'auto' }} emptyMessage="No files">
                    <Frame padding="none" footer={<DataGridPagination sizes={[10, 25, 50]} />}>
                        <DataGridScrollArea orientation="horizontal">
                            <DataGridTable />
                        </DataGridScrollArea>
                    </Frame>
                </DataGrid>
            </Stack>
        </Box>
    );
}
