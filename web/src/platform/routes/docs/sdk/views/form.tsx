import { z } from 'zod';
import examples from './examples';
import { useForm, Form } from '@/views';
import ViewLayout, { ViewCode } from './view-layout';
import { RequestContext } from '@/views/capabilities';
import { Field, Box, Button, Select, Stack, Text } from '@xlonglink/core/ui';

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
                    <Field name="status" label="Status">
                        <Select options={statusOptions} />
                    </Field>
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
        <ViewLayout name="Form" relatedComponents={['Field']} example={{ title: 'Form', preview: <FormExample /> }}>
            <p>
                Wrap each control in a named Field. For custom controls, forward its ref, blur handler and accessibility
                attributes to the focusable element, then call onChange with the next value.
            </p>
            <ViewCode code={examples.Field} />
        </ViewLayout>
    );
}
