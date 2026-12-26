import { zodResolver } from '@hookform/resolvers/zod';
import { Field, Input } from '@xlonglink/core/ui';
import { useForm } from 'react-hook-form';

import { DeploymentSketch } from '@/components/svg/deployment';
import { api } from '@/lib/api';
import { zRegistryCreateWritable } from '@/lib/generated/platform-api-v1/zod.gen';
import { IllustratedForm } from '@/platform/components/illustrated-form';

export function RegistryForm({
    path,
    onSaved,
    onClose
}: {
    path: string;
    onSaved: () => Promise<void>;
    onClose: () => void;
}) {
    const form = useForm({ resolver: zodResolver(zRegistryCreateWritable), defaultValues: { credential: '' } });

    return (
        <IllustratedForm
            form={form}
            title="Connect a registry"
            heading="GitHub Container Registry (ghcr.io)"
            illustration={<DeploymentSketch />}
            onSubmit={async (json) => {
                await api.post(path, { json });
                await onSaved();
                onClose();
            }}
            errorMessage="Could not save the registry. Please try again."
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
