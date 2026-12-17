import ViewLayout, { ViewCode } from './view-layout';

/** Documents scoped Solution queries and explicit refresh. */
export default function UseApiPage() {
    return (
        <ViewLayout
            name="useApi"
            properties={[
                { name: 'path', type: 'string' },
                { name: 'data', type: 'ViewData' },
                { name: 'invalidate', type: '() => Promise<void>' }
            ]}
        >
            <ViewCode
                code={`export default function Items() {
  const [items, invalidate] = useApi('/api/items?status=open');

  return (
    <Stack gap={3}>
      <Button onClick={async () => { await invalidate(); }}>Refresh</Button>
      {items.map((item) => <Text key={item.id}>{item.name}</Text>)}
    </Stack>
  );
}`}
            />
        </ViewLayout>
    );
}
