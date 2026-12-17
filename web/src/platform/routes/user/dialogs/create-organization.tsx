import { z } from 'zod';
import { api } from '@/lib/api';
import { useForm } from 'react-hook-form';
import { Input } from '@xlonglink/core/views';
import { useSubmit } from '@/lib/hooks/use-submit';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { IllustratedForm } from '@/platform/components/illustrated-form';
import { zOrganizationCreate } from '@/lib/generated/platform-api-v1/zod.gen';

const organizationSchema = zOrganizationCreate.extend({
    name: z.string().trim().min(1, 'Please complete this field.').pipe(zOrganizationCreate.shape.name)
});

export default function CreateOrganization({ onClose }: { onClose: () => void }) {
    const client = useQueryClient();
    const form = useForm({ resolver: zodResolver(organizationSchema), defaultValues: { name: '' } });

    async function createOrganization(data: z.output<typeof organizationSchema>) {
        await api.post('/api/v1/organizations', { json: data });
        await client.invalidateQueries({ queryKey: ['api', '/api/v1/me/organizations'], exact: true });
        onClose();
    }

    const submit = useSubmit(createOrganization, () =>
        form.setError('root', { message: 'Could not create the organization. Please try again.' })
    );

    return (
        <IllustratedForm
            form={form}
            title="New organization"
            image={{ src: '/images/new-organization.png', width: 768, height: 768 }}
            onSubmit={form.handleSubmit(submit)}
            onClose={onClose}
            action="Create organization"
        >
            <Input
                id="organization-name"
                name="name"
                label="Name"
                placeholder="Example LongLink"
                required
                aria-required="true"
            />
        </IllustratedForm>
    );
}
