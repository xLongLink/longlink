import { z } from 'zod';
import { api } from '@/lib/api';
import { useForm } from 'react-hook-form';
import { Field, Input } from '@xlonglink/core/ui';
import { useSubmit } from '@/lib/hooks/use-submit';
import { zodResolver } from '@hookform/resolvers/zod';
import { IllustratedForm } from '@/platform/components/illustrated-form';
import { zOrganizationCreate } from '@/lib/generated/platform-api-v1/zod.gen';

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

    async function createOrganization(data: z.output<typeof organizationSchema>) {
        await api.post('/api/v1/organizations', { json: data });
        await onSaved();
        onClose();
    }

    const submit = useSubmit(createOrganization, () =>
        form.setError('root', { message: 'Could not create the organization. Please try again.' })
    );

    return (
        <IllustratedForm
            form={form}
            title="New organization"
            illustration="organization"
            onSubmit={(event) => {
                void form.handleSubmit(submit)(event);
            }}
            onClose={onClose}
            action="Create organization"
        >
            <Field id="organization-name" name="name" label="Name" required>
                <Input placeholder="Example LongLink" aria-required="true" />
            </Field>
        </IllustratedForm>
    );
}
