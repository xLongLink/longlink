import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Field, Input, Text, Textarea } from '@xlonglink/core/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { RegistrationSketch } from '@/components/svg/registration';
import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useSubmit } from '@/lib/hooks/use-submit';
import { IllustratedForm } from '@/platform/components/illustrated-form';

const registrationSchema = schemas.zComputeRegistryCreate.extend({
    name: z.string().trim().pipe(schemas.zComputeRegistryCreate.shape.name),
    gateway_url: schemas.zComputeRegistryCreate.shape.gateway_url.min(1),
    storage_endpoint: schemas.zComputeRegistryCreate.shape.storage_endpoint.min(1),
    kubeconfig: z.string().refine((value) => value.trim().length > 0)
});

async function readKubeconfig(file: File) {
    try {
        return await file.text();
    } catch {
        return null;
    }
}

function useFileReader(onClose: () => void, setContents: (contents: string) => void) {
    const readAttempt = useRef<symbol | null>(null);
    const [fileRead, setFileRead] = useState<
        { kind: 'idle' } | { kind: 'reading' } | { kind: 'error'; message: string }
    >({ kind: 'idle' });

    const cancelRead = useCallback(() => {
        readAttempt.current = null;
    }, []);

    useEffect(() => cancelRead, [cancelRead]);

    function close() {
        cancelRead();
        onClose();
    }

    async function load(selected: File, attempt: symbol) {
        setFileRead({ kind: 'reading' });
        const contents = await readKubeconfig(selected);
        if (attempt !== readAttempt.current) return;
        if (contents === null || !contents.trim()) {
            const message =
                contents === null
                    ? 'Unable to read the kubeconfig file. Choose another file.'
                    : 'The kubeconfig file is empty.';
            setFileRead({ kind: 'error', message });
            return;
        }
        setContents(contents);
        setFileRead({ kind: 'idle' });
    }

    async function selectKubeconfig(selected: File | undefined) {
        const attempt = Symbol('read-config');
        readAttempt.current = attempt;
        setContents('');

        if (!selected) return setFileRead({ kind: 'idle' });
        if (!/\.ya?ml$/iu.test(selected.name)) {
            setFileRead({ kind: 'error', message: `"${selected.name}" is not an accepted file type` });
            return;
        }

        await load(selected, attempt);
    }

    return { fileRead, close, selectKubeconfig };
}

function useKubeconfig(onClose: () => void) {
    const form = useForm({
        resolver: zodResolver(registrationSchema),
        defaultValues: { name: '', gateway_url: '', storage_endpoint: '', kubeconfig: '' }
    });
    const kubeconfig = useWatch({ control: form.control, name: 'kubeconfig' });
    const reader = useFileReader(onClose, (contents) => form.setValue('kubeconfig', contents));
    return { form, kubeconfig, ...reader };
}

function KubeconfigFields({ form, fileRead, selectKubeconfig }: ReturnType<typeof useKubeconfig>) {
    const { isSubmitting } = form.formState;
    const reading = fileRead.kind === 'reading';
    return (
        <>
            <Field
                id="compute-file"
                label="Kubeconfig file"
                error={fileRead.kind === 'error' ? fileRead.message : undefined}
            >
                <Input
                    type="file"
                    accept=".yaml,.yml"
                    disabled={isSubmitting}
                    onChange={(file) => {
                        void selectKubeconfig(file ?? undefined);
                    }}
                />
            </Field>
            <Field name="kubeconfig" label="Kubeconfig" required>
                <Textarea
                    rows={8}
                    placeholder="Paste the Compute kubeconfig"
                    disabled={reading}
                    aria-busy={reading || undefined}
                    spellCheck={false}
                />
            </Field>
            {reading && (
                <Text role="status" tone="muted">
                    Loading
                </Text>
            )}
        </>
    );
}

export function ComputeRegistration({ onSuccess, onClose }: { onClose: () => void; onSuccess: () => Promise<void> }) {
    const config = useKubeconfig(onClose);
    const { form, fileRead, kubeconfig, close } = config;
    async function registerCompute(data: z.output<typeof registrationSchema>) {
        if (fileRead.kind === 'reading') return;

        await api.post('/api/v1/computes', { json: data });
        await onSuccess();
        onClose();
    }

    const submit = useSubmit(registerCompute, () =>
        form.setError('root', { message: 'Could not register the Compute. Please try again.' })
    );
    const reading = fileRead.kind === 'reading';

    return (
        <IllustratedForm
            form={form}
            title="Register Compute"
            illustration={<RegistrationSketch />}
            onSubmit={form.handleSubmit(submit)}
            onClose={close}
            action={
                <Button type="submit" disabled={reading || !kubeconfig.trim()}>
                    Register
                </Button>
            }
        >
            <Field name="name" label="Name">
                <Input />
            </Field>
            <Field name="gateway_url" label="Gateway URL">
                <Input />
            </Field>
            <Field name="storage_endpoint" label="Storage endpoint">
                <Input />
            </Field>
            <KubeconfigFields {...config} />
        </IllustratedForm>
    );
}
