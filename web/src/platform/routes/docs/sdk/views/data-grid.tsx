import ViewLayout from './view-layout';
import { DataGrid } from '@/components/longlink';

const files = Array.from({ length: 32 }, (_, index) => ({
    id: index + 1,
    name: `Document ${index + 1}`,
    type: index % 2 === 0 ? 'PDF' : 'CSV'
}));

/** Demonstrates local search, sorting, selection, and pagination. */
export function DataGridExample() {
    return (
        <DataGrid
            data={files}
            columns={[{ key: 'name', label: 'File' }, { key: 'type' }]}
            searchable
            sortable
            selectable
            pageSize={5}
        />
    );
}

export default function DataGridPage() {
    return (
        <ViewLayout
            name="DataGrid"
            example={{
                title: 'Search, sort, and select files',
                preview: <DataGridExample />,
                code: `const files = Array.from({ length: 32 }, (_, index) => ({
  id: index + 1,
  name: \`Document \${index + 1}\`,
  type: index % 2 === 0 ? 'PDF' : 'CSV'
}));

export default function Files() {
  return (
    <DataGrid
      data={files}
      columns={[{ key: "name", label: "File" }, { key: "type" }]}
      searchable
      sortable
      selectable
      pageSize={5}
    />
  );
}`
            }}
        >
            <p>
                <code>{'<DataGrid data={rows} />'}</code> uses the first row’s keys and shows 10 rows per page. Supply
                columns to choose their order and labels. Use <code>accessor(row)</code> to compute a value for sorting
                and search, and <code>render(value, row)</code> to change its presentation.
            </p>
            <p>
                Selection uses a unique string or numeric <code>id</code> by default. Set <code>rowKey</code> to use
                another field. Use <code>selectable="single"</code> for one row. <code>onSelectionChange</code>
                receives selected rows across pages.
            </p>
            <p>
                For server pagination or custom state, pass <code>table</code> from <code>useTable</code> instead of{' '}
                <code>data</code>. Supply children to replace the default table and pagination.
            </p>
        </ViewLayout>
    );
}
