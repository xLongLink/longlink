import ViewLayout, { ViewCode } from './view-layout';

/** Documents confirmation actions and retry behavior. */
export default function UseConfirmPage() {
    return (
        <ViewLayout
            name="useConfirm"
            properties={[
                { name: 'confirm', type: '(options: ConfirmationOptions) => void' },
                { name: 'ConfirmationOptions.title', type: 'string' },
                { name: 'ConfirmationOptions.description', type: 'string | undefined' },
                { name: 'ConfirmationOptions.cancelLabel', type: 'string', default: 'Cancel' },
                { name: 'ConfirmationOptions.actionLabel', type: 'string' },
                { name: 'ConfirmationOptions.actionVariant', type: '"default" | "destructive"', default: 'default' },
                { name: 'ConfirmationOptions.onAction', type: '() => void | Promise<void>' }
            ]}
        >
            <ViewCode
                code={`export default function DeleteItem({ params }) {
  const confirm = useConfirm();
  const [deleted, setDeleted] = useState(false);
  const form = useForm(\`/api/items/\${params.item}\`, {
    method: 'DELETE',
    onSuccess: () => setDeleted(true)
  });

  if (deleted) return <Link href="/items">Back to items</Link>;

  return (
    <Button onClick={() => confirm({
      title: 'Delete item?',
      description: 'This cannot be undone.',
      actionLabel: 'Delete',
      actionVariant: 'destructive',
      onAction: async () => {
        await form.submit();
      }
    })}>
      Delete
    </Button>
  );
}`}
            />
        </ViewLayout>
    );
}
