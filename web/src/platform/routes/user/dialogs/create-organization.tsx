import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Dialog, Field, Form, Input, Stack, Text } from '@xlonglink/core/ui';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { api } from '@/lib/api';
import { zOrganizationCreate } from '@/lib/generated/platform-api-v1/zod.gen';
import { useFormSubmit } from '@/lib/hooks/use-submit';

const organizationSchema = zOrganizationCreate.extend({
    name: z.string().trim().min(1, 'Please complete this field.').pipe(zOrganizationCreate.shape.name)
});

export default function CreateOrganization({
    onSaved,
    onClose
}: {
    onSaved: () => Promise<void>;
    onClose: () => void;
}) {
    const form = useForm({ resolver: zodResolver(organizationSchema), defaultValues: { name: '' } });

    const submit = useFormSubmit(
        form,
        async (json) => {
            await api.post('/api/v1/organizations', { json });
            await onSaved();
            onClose();
        },
        'Could not create the organization. Please try again.'
    );
    const pending = form.formState.isSubmitting;
    const error = form.formState.errors.root?.message;
    return (
        <Dialog
            open
            size="sm"
            title="New organization"
            dismissible={!pending}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
        >
            <Form form={form} noValidate onSubmit={submit}>
                <fieldset disabled={pending} aria-busy={pending}>
                    <Stack gap={4}>
                        <Field id="organization-name" name="name" label="Name" required>
                            <Input placeholder="Example LongLink" aria-required="true" />
                        </Field>
                        {error && (
                            <Text role="alert" tone="destructive">
                                {error}
                            </Text>
                        )}
                        <Stack direction="horizontal" justify="end" gap={2}>
                            <Button variant="outline" onClick={onClose}>
                                Cancel
                            </Button>
                            <Button type="submit">Create organization</Button>
                        </Stack>
                    </Stack>
                </fieldset>
            </Form>
        </Dialog>
    );
}
