import { Input } from '@/components/longlink';
import FormDocumentation from './form-documentation';

/** Shows a native text input with control-owned labeling and feedback. */
export function InputExample() {
    return <Input name="name" label="Name" description="The order name." defaultValue="New order" required />;
}

/** Documents native input behavior and schema-backed forms. */
export default function InputPage() {
    return (
        <FormDocumentation
            name="Input"
            preview={<InputExample />}
            code={`const schema = z.object({ name: z.string().trim().min(1, "Enter an order name.") });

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
}`}
        />
    );
}
