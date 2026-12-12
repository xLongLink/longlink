// @vitest-environment happy-dom
import { act, useState } from 'react';
import { withMounted } from '../../render';
import { it, expect } from 'vite-plus/test';
import userEvent from '@testing-library/user-event';
import { filterFn_includesString } from '@tanstack/react-table';
import { useTable } from '@/components/longlink/hooks/use-table';
import type { ColumnDef, RowSelectionState } from '@/components/longlink/hooks/use-table';
import {
    DataGrid,
    DataGridTable,
    DataGridPagination,
    DataGridColumnHeader,
    DataGridTableRowSelect,
    DataGridTableRowSelectAll,
    dataGridFeatures,
    type DataGridFeatures
} from '@/components/longlink';

type Shipment = { id: string; name: string; price: number };

it('sorts computed values before pagination and keeps selection across searches', async () => {
    // Arrange
    const user = userEvent.setup();
    const rows = [
        { id: 1, price: 20 },
        { id: 2, price: 3 }
    ];
    let selected: typeof rows = [];
    await withMounted(
        <DataGrid
            data={rows}
            pageSize={1}
            searchable
            sortable
            selectable
            onSelectionChange={(value) => {
                selected = value;
            }}
            columns={[{ key: 'total', accessor: (row) => row.price * 2, render: (value) => `$${String(value)}` }]}
        />,
        async (output) => {
            const sort = output.querySelector<HTMLButtonElement>('thead button:not([role="checkbox"])');
            const search = output.querySelector('input[type="search"]');
            if (!sort || !(search instanceof HTMLInputElement)) throw new Error('Missing grid controls');
            // Act
            await act(async () => user.click(sort));
            // Assert
            expect(output.querySelector('tbody')?.textContent).toContain('$6');
            const select = output.querySelector<HTMLElement>('tbody [aria-label="Select row"]');
            const next = [...output.querySelectorAll('button')].find(
                (button) => button.textContent === 'Go to next page'
            );
            if (!select || !next) throw new Error('Missing selection or pagination');
            // Act
            await act(async () => user.click(select));
            await act(async () => user.click(next));
            // Assert
            expect(selected).toEqual([rows[1]]);
            expect(output.querySelector('tbody')?.textContent).toContain('$40');
            // Act
            await act(async () => user.type(search, '6'));
            // Assert
            expect(output.textContent).toContain('1 - 1 of 1');
            expect(output.querySelector('tbody [aria-label="Select row"]')?.getAttribute('aria-checked')).toBe('true');
        }
    );
});

it('replaces the selected record in single mode without activating the row', async () => {
    // Arrange
    const user = userEvent.setup();
    const data = [{ code: 'a' }, { code: 'b' }];
    const events: string[] = [];
    await withMounted(
        <DataGrid
            data={data}
            rowKey="code"
            selectable="single"
            onRowClick={() => events.push('row')}
            onSelectionChange={(rows) => events.push(rows.map((row) => row.code).join(','))}
        />,
        async (output) => {
            // Act
            for (const checkbox of output.querySelectorAll<HTMLElement>('tbody [aria-label="Select row"]')) {
                await act(async () => user.click(checkbox));
            }
            // Assert
            expect(events).toEqual(['a', 'b']);
            expect(output.querySelectorAll('tbody [aria-checked="true"]')).toHaveLength(1);
        }
    );
});

const columns: ColumnDef<DataGridFeatures, Shipment>[] = [
    {
        id: 'selection',
        header: () => <DataGridTableRowSelectAll />,
        cell: ({ row }) => <DataGridTableRowSelect row={row} />,
        enableSorting: false
    },
    { accessorKey: 'name', header: 'Shipment', enableSorting: false },
    { accessorKey: 'price', header: ({ column }) => <DataGridColumnHeader column={column} title="Price" /> }
];

it('paginates an externally controlled table without requiring child primitives', async () => {
    // Arrange
    const user = userEvent.setup();
    function Orders() {
        const [pagination, setPagination] = useState({ pageSize: 10, pageIndex: 0 });
        const table = useTable({
            features: dataGridFeatures,
            data: [{ name: pagination.pageIndex ? 'Second' : 'First' }],
            columns: [{ accessorKey: 'name', header: 'Name' }],
            state: { pagination },
            onPaginationChange: setPagination,
            manualPagination: true,
            rowCount: 11
        });
        return <DataGrid table={table} />;
    }
    await withMounted(<Orders />, async (output) => {
        const next = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Go to next page');
        if (!next) throw new Error('Missing server pagination');
        // Act
        await act(async () => user.click(next));
        // Assert
        expect(output.querySelector('tbody')?.textContent).toContain('Second');
        expect(output.textContent).toContain('11 - 11 of 11');
    });
});

it('uses server totals for pagination while preserving displayed rows and their ARIA bounds', async () => {
    // Arrange
    const user = userEvent.setup();

    function Shipments() {
        const [total, setTotal] = useState(25);
        const table = useTable({
            features: dataGridFeatures,
            data: [
                { id: 'north', name: 'North', price: 10 },
                { id: 'draft', name: 'Draft', price: 2 }
            ],
            columns,
            getRowId: (row) => row.id,
            manualPagination: true,
            rowCount: total,
            initialState: { pagination: { pageIndex: 0, pageSize: 2 }, rowPinning: { top: ['draft'], bottom: [] } }
        });

        return (
            <>
                <button type="button" onClick={() => setTotal(1)}>
                    Update total
                </button>
                <DataGrid table={table} tableLayout={{ cellSelection: true }}>
                    <DataGridTable />
                    <DataGridPagination sizes={[2]} />
                </DataGrid>
            </>
        );
    }

    await withMounted(<Shipments />, async (output) => {
        expect(output.querySelector('table')?.getAttribute('aria-rowcount')).toBe('26');
        expect(output.textContent).toContain('1 - 2 of 25');
        expect(output.querySelectorAll('tbody tr')).toHaveLength(2);
        const next = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Go to next page');
        if (!next) throw new Error('Expected next page control');

        // Act
        await act(async () => user.click(next));

        // Assert
        expect(output.textContent).toContain('3 - 4 of 25');
        expect(output.querySelectorAll('tbody tr')).toHaveLength(2);

        // Act
        const update = output.querySelector<HTMLButtonElement>('button');
        if (!update) throw new Error('Expected total update control');
        await act(async () => user.click(update));

        // Assert
        expect(output.querySelector('table')?.getAttribute('aria-rowcount')).toBe('3');
        expect(output.querySelectorAll('tbody tr')).toHaveLength(2);
        expect([...output.querySelectorAll('button')].some((button) => button.textContent === 'Go to next page')).toBe(
            false
        );
    });
});

it('updates pagination and select-all availability from the filtered row model', async () => {
    // Arrange
    const user = userEvent.setup();

    function Shipments() {
        const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
        const table = useTable({
            features: dataGridFeatures,
            data: [
                { id: 'north', name: 'North', price: 10 },
                { id: 'south', name: 'South', price: 2 }
            ],
            columns: columns.map((column) => ({ ...column, filterFn: filterFn_includesString })),
            getRowId: (row) => row.id,
            enableRowSelection: true,
            state: { rowSelection },
            onRowSelectionChange: setRowSelection
        });

        return (
            <>
                <button type="button" onClick={() => table.setColumnFilters([{ id: 'name', value: 'North' }])}>
                    Filter north
                </button>
                <button type="button" onClick={() => table.setColumnFilters([{ id: 'name', value: 'missing' }])}>
                    Filter missing
                </button>
                <output aria-label="Selected shipments">
                    {Object.keys(rowSelection)
                        .filter((id) => rowSelection[id])
                        .join(',')}
                </output>
                <DataGrid table={table}>
                    <DataGridTable />
                    <DataGridPagination />
                </DataGrid>
            </>
        );
    }

    await withMounted(<Shipments />, async (output) => {
        const selectAll = output.querySelector<HTMLElement>('[role="checkbox"][aria-label="Select all"]');
        if (!selectAll) throw new Error('Expected select-all control');
        const select = output.querySelector<HTMLElement>('tbody [aria-label="Select row"]');
        if (!select) throw new Error('Expected row selection control');
        expect(output.textContent).toContain('1 - 2 of 2');
        const [north, missing] = output.querySelectorAll<HTMLButtonElement>('button');
        if (!north || !missing) throw new Error('Expected filter controls');

        // Act
        await act(async () => user.click(select));

        // Assert
        expect(selectAll.getAttribute('aria-checked')).toBe('mixed');

        // Act
        await act(async () => user.click(select));
        await act(async () => user.click(north));

        // Assert
        expect(output.textContent).toContain('1 - 1 of 1');
        expect(output.querySelectorAll('tbody tr')).toHaveLength(1);
        expect(
            output.querySelector('[role="checkbox"][aria-label="Select all"]')?.getAttribute('aria-disabled')
        ).not.toBe('true');

        // Act
        await act(async () => user.click(selectAll));

        // Assert
        expect(output.querySelector('output')?.textContent).toBe('north');
        expect(output.querySelector('tbody [aria-label="Select row"]')?.getAttribute('aria-checked')).toBe('true');
        expect(selectAll.getAttribute('aria-checked')).toBe('true');

        // Act
        await act(async () => user.click(missing));

        // Assert
        expect(output.textContent).toContain('0 - 0 of 0');
        expect(output.querySelector('[role="checkbox"][aria-label="Select all"]')?.getAttribute('aria-disabled')).toBe(
            'true'
        );
    });
});

it.each([undefined, 'onChange'] as const)(
    'previews column resizing according to the table mode %s and commits on release',
    async (columnResizeMode) => {
        // Arrange
        function Shipments() {
            const [visible, setVisible] = useState(true);
            const table = useTable({
                features: dataGridFeatures,
                data: [{ id: 'north', name: 'North', price: 10 }],
                columns: [{ accessorKey: 'name', header: 'Shipment', size: 150 }],
                columnResizeMode
            });

            return (
                <>
                    <button type="button" onClick={() => setVisible(false)}>
                        Remove grid
                    </button>
                    <output>{table.getColumn('name')?.getSize()}</output>
                    {visible && (
                        <DataGrid table={table} tableLayout={{ columnsResizable: true }}>
                            <DataGridTable />
                        </DataGrid>
                    )}
                </>
            );
        }

        await withMounted(<Shipments />, async (output) => {
            const handle = output.querySelector<HTMLElement>('[data-slot="data-grid-table-resize-handle"]');
            const table = output.querySelector('table');
            if (!handle || !table) throw new Error('Expected resizable table');
            const originalCursor = document.body.style.cursor;

            // Act
            await act(async () => {
                handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 100, button: 0 }));
                document.dispatchEvent(new MouseEvent('mousemove', { clientX: 140 }));
            });

            // Assert
            expect(document.body.style.cursor).toBe('col-resize');
            expect(table.style.getPropertyValue('--col-name-size')).toBe(
                columnResizeMode === 'onChange' ? '190' : '150'
            );
            expect(!!output.querySelector('[data-slot="data-grid-table-resize-indicator"]')).toBe(
                columnResizeMode !== 'onChange'
            );

            // Act
            await act(async () => {
                document.dispatchEvent(new MouseEvent('mouseup', { clientX: 140 }));
            });

            // Assert
            expect(table.style.getPropertyValue('--col-name-size')).toBe('190');
            expect(document.body.style.cursor).toBe(originalCursor);
            await act(async () => {
                document.dispatchEvent(new MouseEvent('mousemove', { clientX: 200 }));
            });
            expect(table.style.getPropertyValue('--col-name-size')).toBe('190');

            // Act
            await act(async () => {
                handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 100, button: 0 }));
                document.dispatchEvent(new MouseEvent('mousemove', { clientX: 120 }));
                output.querySelector('button')?.click();
            });

            // Assert
            expect(output.querySelector('table')).toBeNull();
            expect(document.body.style.cursor).toBe(originalCursor);
            expect(output.querySelector('output')?.textContent).toBe('210');

            // Act
            await act(async () => {
                document.dispatchEvent(new MouseEvent('mousemove', { clientX: 400 }));
                document.dispatchEvent(new MouseEvent('mouseup', { clientX: 400 }));
            });

            // Assert
            expect(output.querySelector('output')?.textContent).toBe('210');
        });
    }
);
