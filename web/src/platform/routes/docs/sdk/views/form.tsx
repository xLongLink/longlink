import { z } from 'zod';
import ViewLayout from './view-layout';
import { RequestContext } from '@/lib/view-capabilities';
import { Box, Button, Form, Select, Stack, Text, useForm } from '@/components/longlink';
import { CodeBlock, CodeBlockCopyButton } from '@/components/reui/code-block/code-block';

const statusOptions = [
    { value: 'open', label: 'Open' },
    { value: 'closed', label: 'Closed' }
];

const schema = z.object({ status: z.enum(['open', 'closed']) });

export function FormExample() {
    return (
        <RequestContext value={async () => null}>
            <OrderStatus />
        </RequestContext>
    );
}

function OrderStatus() {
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
}

export default function FormPage() {
    return (
        <ViewLayout
            name="Form"
            relatedComponents={['Field', 'Controller']}
            example={{
                title: 'Form',
                preview: <FormExample />,
                code: `const statusOptions = [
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
}`
            }}
        >
            <p>
                Named controls bind automatically. Use Field for custom controls. Forward its ref, blur handler and
                accessibility attributes to the focusable element, then call onChange with the next value.
            </p>
            <CodeBlock
                language="jsx"
                code={`export default function Quantity() {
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
}`}
            >
                <CodeBlockCopyButton />
            </CodeBlock>
        </ViewLayout>
    );
}
