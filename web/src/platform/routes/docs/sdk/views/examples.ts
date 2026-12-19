import examples from '@xlonglink/core/docs/examples.json';

export default {
    ...examples,
    Form: `const statusOptions = [
  { value: 'open', label: 'Open' },
  { value: 'closed', label: 'Closed' }
];

const schema = z.object({ status: z.enum(['open', 'closed']) });

export default function OrderStatus() {
  const form = useForm('/api/orders', { schema, defaultValues: { status: 'open' } });
  const { errors, isDirty, isSubmitting, isSubmitSuccessful } = form.formState;

  return (
    <Box width={320} maxWidth="100%">
      <Form form={form}>
        <Stack gap={3}>
          <Select name="status" label="Status" options={statusOptions} />
          <Stack direction="horizontal" gap={2}>
            <Button type="submit">Save</Button>
            <Button type="reset" variant="outline" disabled={!isDirty || isSubmitting}>
              Reset
            </Button>
          </Stack>
          {errors.root?.message && <Text role="alert">{errors.root.message}</Text>}
          {isSubmitSuccessful && <Text role="status">Status saved.</Text>}
        </Stack>
      </Form>
    </Box>
  );
}`,
    Input: `const schema = z.object({ name: z.string().trim().min(1, "Enter an order name.") });

function Example() {
  const form = useForm("/api/orders", {
    schema,
    defaultValues: { name: "New order" },
  });

  return (
    <Form form={form}>
      <Stack gap={4}>
        <Input name="name" label="Name" description="The order name." />
        <Button type="submit">Save</Button>
        {form.formState.errors.root?.message && <p role="alert">{form.formState.errors.root.message}</p>}
      </Stack>
    </Form>
  );
}`,
    Controller: `export default function Quantity() {
  const form = useForm('/api/orders', { defaultValues: { quantity: 1 } });

  return (
    <Controller
      name="quantity"
      control={form.control}
      render={({ field }) => (
        <Button ref={field.ref} onBlur={field.onBlur} onClick={() => field.onChange(field.value + 1)}>
          Add one ({field.value})
        </Button>
      )}
    />
  );
}`,
    Field: `export default function Quantity() {
  const form = useForm('/api/orders', { defaultValues: { quantity: 1 } });

  return (
    <Form form={form}>
      <Stack gap={3}>
        <Field name="quantity" label="Quantity">
          {({ value, onChange, ...control }) => (
            <Button {...control} type="button" onClick={() => onChange(value + 1)}>
              Add one ({value})
            </Button>
          )}
        </Field>
        <Button type="submit">Save</Button>
      </Stack>
    </Form>
  );
}`,
    Link: `function Example() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Stack>
      <Link href="/orders">Orders</Link>
      <Link href="/api/documents/sample" download="sample-document.txt">
        sample-document.txt
      </Link>
      <Link onClick={() => setIsOpen(true)} aria-haspopup="dialog">Preview document</Link>
      {isOpen && (
        <Dialog title="sample-document.txt" open onOpenChange={setIsOpen}>
          <FileViewer src="/api/documents/sample" title="sample-document.txt" />
        </Dialog>
      )}
    </Stack>
  );
}`,
    FileViewer: `function Example() {
  return (
    <Dialog title="Report" size="full" trigger={<Button>Open report</Button>}>
      <Box width="100%" height="100%">
        <FileViewer src="/api/reports/latest" title="report.pdf" fit="page" />
      </Box>
    </Dialog>
  );
}`,
    Filters: `export default function Example() {
  return <Filters id="inventory" fields={[{ id: 'city', label: 'City' }]} />;
}`
};
