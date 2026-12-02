const items = [
    { id: 'office-chair', title: 'Office chair', category: 'Furniture', status: 'Available' },
    { id: 'desk-lamp', title: 'Desk lamp', category: 'Lighting', status: 'In use' },
    { id: 'standing-desk', title: 'Standing desk', category: 'Furniture', status: 'Available' }
];

/** Lists sample items with links to their detail views. */
export default function Items() {
    const table = useTable({
        features: dataGridFeatures,
        data: items,
        getRowId: (item) => item.id,
        columns: [
            {
                accessorKey: 'title',
                header: 'Item',
                cell: ({ row: { original: item } }) => <Link href={`/items/${item.id}`}>{item.title}</Link>
            },
            { accessorKey: 'category', header: 'Category' },
            { accessorKey: 'status', header: 'Status' }
        ]
    });

    return (
        <Stack gap={4} paddingInline={8} paddingBlock={2}>
            <Heading level={1}>Items</Heading>
            <DataGrid table={table} tableLayout={{ rowBorder: true, headerBorder: true }}>
                <DataGridContainer>
                    <DataGridScrollArea orientation="horizontal">
                        <DataGridTable />
                    </DataGridScrollArea>
                </DataGridContainer>
            </DataGrid>
        </Stack>
    );
}
