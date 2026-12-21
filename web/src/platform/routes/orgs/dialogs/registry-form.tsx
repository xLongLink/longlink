import { api } from '@/lib/api';
import { useForm } from 'react-hook-form';
import { Field, Input } from '@xlonglink/core/ui';
import { useSubmit } from '@/lib/hooks/use-submit';
import { zodResolver } from '@hookform/resolvers/zod';
import { IllustratedForm } from '@/platform/components/illustrated-form';
import { zRegistryCreateWritable } from '@/lib/generated/platform-api-v1/zod.gen';

export function RegistryForm({
    base,
    onSaved,
    onClose
}: {
    base: string;
    onSaved: () => Promise<void>;
    onClose: () => void;
}) {
    const form = useForm({ resolver: zodResolver(zRegistryCreateWritable), defaultValues: { credential: '' } });

    const submit = useSubmit(
        async (data: { credential: string }) => {
            await api.post(`${base}/registries`, { json: data });
            await onSaved();
            onClose();
        },
        () => form.setError('root', { message: 'Could not save the registry. Please try again.' })
    );

    return (
        <IllustratedForm
            form={form}
            title="Connect a registry"
            heading="GitHub Container Registry (ghcr.io)"
            illustration="registry"
            onSubmit={(event) => {
                void form.handleSubmit(submit)(event);
            }}
            onClose={onClose}
            action="Save"
        >
            <Field
                id="registry-credential"
                name="credential"
                label="Personal access token (classic)"
                description="Requires the read:packages scope."
            >
                <Input type="password" placeholder="ghp_..." autoComplete="new-password" />
            </Field>
        </IllustratedForm>
    );
}
