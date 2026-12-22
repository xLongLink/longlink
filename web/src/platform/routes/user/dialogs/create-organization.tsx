import { zodResolver } from '@hookform/resolvers/zod';
import { Field, Input } from '@xlonglink/core/ui';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { OrganizationSketch } from '@/components/svg/organization';
import { api } from '@/lib/api';
import { zOrganizationCreate } from '@/lib/generated/platform-api-v1/zod.gen';
import { useSubmit } from '@/lib/hooks/use-submit';
import { IllustratedForm } from '@/platform/components/illustrated-form';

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
            illustration={<OrganizationSketch />}
            onSubmit={form.handleSubmit(submit)}
            onClose={onClose}
            action="Create organization"
        >
            <Field id="organization-name" name="name" label="Name" required>
                <Input placeholder="Example LongLink" aria-required="true" />
            </Field>
        </IllustratedForm>
    );
}
