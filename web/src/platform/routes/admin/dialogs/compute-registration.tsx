import { z } from 'zod';
import { api } from '@/lib/api';
import { useSubmit } from '@/lib/hooks/use-submit';
import { useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { IllustratedForm } from '@/platform/components/illustrated-form';
import { Field, Text, Input, Button, Textarea } from '@xlonglink/core/ui';

const registrationSchema = schemas.zComputeRegistryCreate.extend({
    name: z.string().trim().pipe(schemas.zComputeRegistryCreate.shape.name),
    gateway_url: schemas.zComputeRegistryCreate.shape.gateway_url.min(1),
    storage_endpoint: schemas.zComputeRegistryCreate.shape.storage_endpoint.min(1),
    kubeconfig: z.string().refine((value) => value.trim().length > 0)
});

function useFileReader(onClose: () => void, setContents: (contents: string) => void) {
    const readAttempt = useRef<symbol | null>(null);
    const [fileRead, setFileRead] = useState<
        { kind: 'idle' } | { kind: 'reading' } | { kind: 'error'; message: string }
    >({ kind: 'idle' });

    useEffect(
        () => () => {
            readAttempt.current = null;
        },
        []
    );

    function close() {
        readAttempt.current = null;
        onClose();
    }

    async function readFile(selected: File, attempt: symbol) {
        try {
            const contents = await selected.text();

            if (attempt !== readAttempt.current) return;

            if (!contents.trim()) {
                setFileRead({ kind: 'error', message: 'The kubeconfig file is empty.' });

                return;
            }

            setContents(contents);
            setFileRead({ kind: 'idle' });
        } catch {
            if (attempt !== readAttempt.current) return;

            setFileRead({ kind: 'error', message: 'Unable to read the kubeconfig file. Choose another file.' });
        }
    }

    function beginRead() {
        const attempt = Symbol('read-config');
        readAttempt.current = attempt;
        setContents('');
        return attempt;
    }

    return { beginRead, fileRead, setFileRead, close, readFile };
}

function useKubeconfig(onClose: () => void) {
    const form = useForm({
        resolver: zodResolver(registrationSchema),
        defaultValues: { name: '', gateway_url: '', storage_endpoint: '', kubeconfig: '' }
    });
    const kubeconfig = useWatch({ control: form.control, name: 'kubeconfig' });
    const { beginRead, fileRead, setFileRead, close, readFile } = useFileReader(onClose, (contents) =>
        form.setValue('kubeconfig', contents)
    );

    async function selectKubeconfig(selected: File | undefined) {
        const attempt = beginRead();

        if (!selected) {
            setFileRead({ kind: 'idle' });

            return;
        }

        if (!/\.ya?ml$/iu.test(selected.name)) {
            setFileRead({ kind: 'error', message: `"${selected.name}" is not an accepted file type` });

            return;
        }

        setFileRead({ kind: 'reading' });
        await readFile(selected, attempt);
    }
    return { form, kubeconfig, fileRead, close, selectKubeconfig };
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
    }

    const submit = useSubmit(registerCompute, () =>
        form.setError('root', { message: 'Could not register the Compute. Please try again.' })
    );
    const reading = fileRead.kind === 'reading';

    return (
        <IllustratedForm
            form={form}
            title="Register Compute"
            illustration="compute"
            onSubmit={(event) => {
                void form.handleSubmit(submit)(event);
            }}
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
