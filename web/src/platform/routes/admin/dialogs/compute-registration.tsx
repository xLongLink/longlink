import { z } from 'zod';
import { api } from '@/lib/api';
import { useSubmit } from '@/lib/hooks/use-submit';
import { useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { Text, Input, Button, Textarea } from '@xlonglink/core/views';
import { IllustratedForm } from '@/platform/components/illustrated-form';

const registrationSchema = schemas.zComputeRegistryCreate.extend({
    name: z.string().trim().pipe(schemas.zComputeRegistryCreate.shape.name),
    gateway_url: schemas.zComputeRegistryCreate.shape.gateway_url.min(1),
    storage_endpoint: schemas.zComputeRegistryCreate.shape.storage_endpoint.min(1),
    kubeconfig: z.string().refine((value) => value.trim().length > 0)
});

export function ComputeRegistration({ onSuccess, onClose }: { onClose: () => void; onSuccess: () => Promise<void> }) {
    const form = useForm({
        resolver: zodResolver(registrationSchema),
        defaultValues: { name: '', gateway_url: '', storage_endpoint: '', kubeconfig: '' }
    });

    const kubeconfig = useWatch({ control: form.control, name: 'kubeconfig' });
    const readAttempt = useRef<symbol | null>(null);
    const [fileRead, setFileRead] = useState<
        { kind: 'idle' } | { kind: 'reading' } | { kind: 'error'; message: string }
    >({ kind: 'idle' });

    useEffect(() => {
        return () => {
            readAttempt.current = null;
        };
    }, []);

    function close() {
        readAttempt.current = null;
        onClose();
    }

    async function selectKubeconfig(selected: File | undefined) {
        const attempt = Symbol();
        readAttempt.current = attempt;
        form.setValue('kubeconfig', '');

        if (!selected) {
            setFileRead({ kind: 'idle' });

            return;
        }

        if (!/\.ya?ml$/i.test(selected.name)) {
            setFileRead({ kind: 'error', message: `"${selected.name}" is not an accepted file type` });

            return;
        }

        setFileRead({ kind: 'reading' });

        try {
            const kubeconfig = await selected.text();

            if (attempt !== readAttempt.current) return;

            if (!kubeconfig.trim()) {
                setFileRead({ kind: 'error', message: 'The kubeconfig file is empty.' });

                return;
            }

            form.setValue('kubeconfig', kubeconfig);
            setFileRead({ kind: 'idle' });
        } catch {
            if (attempt !== readAttempt.current) return;

            setFileRead({ kind: 'error', message: 'Unable to read the kubeconfig file. Choose another file.' });
        }
    }

    async function registerCompute(data: z.output<typeof registrationSchema>) {
        if (fileRead.kind === 'reading') return;

        await api.post('/api/v1/computes', { json: data });
        await onSuccess();
    }

    const submit = useSubmit(registerCompute, () =>
        form.setError('root', { message: 'Could not register the Compute. Please try again.' })
    );
    const { isSubmitting } = form.formState;
    const reading = fileRead.kind === 'reading';

    return (
        <IllustratedForm
            form={form}
            title="Register Compute"
            image={{ src: '/images/capacity-dialog.png', width: 768, height: 768 }}
            onSubmit={form.handleSubmit(submit)}
            onClose={close}
            action={
                <Button type="submit" disabled={reading || !kubeconfig.trim()}>
                    Register
                </Button>
            }
        >
            <Input name="name" label="Name" />
            <Input name="gateway_url" label="Gateway URL" />
            <Input name="storage_endpoint" label="Storage endpoint" />
            <Input
                id="compute-file"
                label="Kubeconfig file"
                type="file"
                accept=".yaml,.yml"
                disabled={isSubmitting}
                error={fileRead.kind === 'error' ? fileRead.message : undefined}
                onChange={async (event) => {
                    await selectKubeconfig(event.target.files?.[0]);
                }}
            />
            <Textarea
                name="kubeconfig"
                label="Kubeconfig"
                rows={8}
                placeholder="Paste the Compute kubeconfig"
                required
                disabled={reading}
                aria-busy={reading || undefined}
                spellCheck={false}
            />
            {reading && (
                <Text role="status" tone="muted">
                    Loading
                </Text>
            )}
        </IllustratedForm>
    );
}
