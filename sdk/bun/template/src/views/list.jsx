/* global Box, Button, DataGrid, DataGridColumnHeader, DataGridPagination, DataGridScrollArea, DataGridTable, Dialog, Empty, FileType, FileViewer, Filters, Frame, Input, Stack, createFilterQuery, dataGridFeatures, flattenFilterConditions, useMemo, useState, useTable */

const files = [
    'example.png',
    'garden.jpg',
    'example.gif',
    'example.webp',
    'example.pdf',
    'example.txt',
    'example.py',
    'example.json',
    'example.tsx',
    'example.yaml'
].map((filename) => ({ filename, type: filename.split('.').at(-1) }));

/** @type {Parameters<typeof Filters>[0]['fields']} */
const fields = [
    {
        id: 'type',
        label: 'Type',
        type: 'multiselect',
        operators: [{ value: 'in', label: 'is any of', arity: 'many' }],
        options: files.map((file) => ({ value: file.type, label: file.type.toUpperCase() }))
    }
];

/** Lists bundled file types with on-demand preview dialogs. */
export default function List() {
    const [search, setSearch] = useState('');
    const [preview, setPreview] = useState(null);
    const [query, setQuery] = useState(() => createFilterQuery());
    const term = search.trim().toLowerCase();
    const filtered = useMemo(() => {
        const conditions = flattenFilterConditions(query);
        return files.filter(
            (file) =>
                file.filename.includes(term) &&
                conditions.every(
                    (condition) =>
                        condition.values.length === 0 || condition.values.includes(file.type) !== condition.negated
                )
        );
    }, [term, query]);

    const columns = [
        {
            accessorKey: 'filename',
            header: ({ column }) => <DataGridColumnHeader column={column} title="File" />,
            cell: ({ row }) => (
                <Button
                    variant="link"
                    size={null}
                    onClick={() => setPreview(row.original.filename)}
                    aria-haspopup="dialog"
                >
                    <Stack direction="horizontal" align="center" gap={2}>
                        <FileType type={row.original.type} size="xs" aria-hidden="true" />
                        {row.original.filename}
                    </Stack>
                </Button>
            )
        },
        {
            accessorKey: 'type',
            header: ({ column }) => <DataGridColumnHeader column={column} title="Type" />,
            cell: ({ row }) => row.original.type.toUpperCase()
        }
    ];

    const table = useTable({
        features: dataGridFeatures,
        data: filtered,
        columns,
        getRowId: (file) => file.filename,
        initialState: { sorting: [{ id: 'filename', desc: false }], pagination: { pageIndex: 0, pageSize: 10 } }
    });

    return (
        <Stack padding={2}>
            <DataGrid
                table={table}
                tableLayout={{ dense: true, headerBackground: false, rowBorder: true }}
                emptyMessage={
                    <Empty title="No files found">
                        <Button type="button" size="sm" variant="outline" onClick={() => setSearch('')}>
                            Clear search
                        </Button>
                    </Empty>
                }
            >
                <Frame
                    variant="ghost"
                    stacked
                    dense
                    spacing="sm"
                    padding="none"
                    action={
                        <Stack direction="horizontal" align="center" justify="between" wrap="wrap" gap={3}>
                            <Filters
                                id="list-filter"
                                fields={fields}
                                query={query}
                                onQueryChange={(next) => {
                                    setQuery(next);
                                    table.setPageIndex(0);
                                }}
                                showClear
                            />
                            <Box width={384} maxWidth="100%">
                                <Input
                                    aria-label="Search files"
                                    placeholder="Search files"
                                    value={search}
                                    onChange={(value) => {
                                        setSearch(value);
                                        table.setPageIndex(0);
                                    }}
                                />
                            </Box>
                        </Stack>
                    }
                    footer={<DataGridPagination sizes={[5, 10, 25]} />}
                >
                    <DataGridScrollArea orientation="horizontal">
                        <DataGridTable />
                    </DataGridScrollArea>
                </Frame>
            </DataGrid>
            {preview !== null && (
                <Dialog open size="full" title={preview} onOpenChange={() => setPreview(null)}>
                    <FileViewer src={`/assets/${preview}`} title={preview} />
                </Dialog>
            )}
        </Stack>
    );
}
