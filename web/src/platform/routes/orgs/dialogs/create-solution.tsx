import { z } from 'zod';
import { api } from '@/lib/api';
import { useForm } from 'react-hook-form';
import { Link } from '@/components/ui/link';
import { useSubmit } from '@/lib/hooks/use-submit';
import { zodResolver } from '@hookform/resolvers/zod';
import { Field, Input, Stack, Button } from '@xlonglink/core';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useEffect, useRef, useState, useTransition } from 'react';
import { IllustratedForm } from '@/platform/components/illustrated-form';

/** Owns image inspection and configuration for one creation attempt. */
export default function CreateSolution({
    organizationId,
    onSaved,
    onClose
}: {
    organizationId: string;
    onSaved: () => Promise<void>;
    onClose: () => void;
}) {
    const [stage, setStage] = useState<'image' | 'configure'>('image');
    const [inspection, setInspection] = useState<{
        source: string;
        metadata: z.output<typeof schemas.zLongLinkMetadata>;
    }>();
    const [pending, startSubmission] = useTransition();
    const request = useRef<AbortController | null>(null);

    // Cancel an unfinished inspection when the dialog's attempt ends.
    useEffect(() => () => request.current?.abort(), []);

    const schema = schemas.zSolutionCreate
        .extend({
            image: z.string().trim().min(1),
            name: z.string().trim().pipe(schemas.zSolutionCreate.shape.name),
            description: schemas.zSolutionCreate.shape.description.unwrap().unwrap(),
            envs: schemas.zSolutionCreate.shape.envs.unwrap()
        })
        .superRefine((values, context) => {
            for (const environment of inspection?.metadata.environments ?? []) {
                if (environment.required && !values.envs[environment.name]?.trim()) {
                    context.addIssue({
                        code: 'custom',
                        path: ['envs', environment.name],
                        message: 'Please complete this field.'
                    });
                }
            }
        });

    const form = useForm({
        resolver: zodResolver(schema),
        defaultValues: { image: '', name: '', description: '', envs: {} }
    });

    const submit = useSubmit<void>(
        async () => {
            form.clearErrors('root');

            if (stage === 'configure') {
                await form.handleSubmit(async (data) => {
                    if (!inspection || data.image !== inspection.source) return;
                    const json = {
                        ...data,
                        description: data.description || null,
                        envs: Object.fromEntries(Object.entries(data.envs).filter(([, value]) => value !== ''))
                    };

                    await api.post(`/api/v1/organizations/${organizationId}/solutions`, { json });
                    await onSaved();
                    onClose();
                })();
                return;
            }

            try {
                if (!(await form.trigger('image', { shouldFocus: true }))) return;
                const image = form.getValues('image').trim();

                if (inspection?.source === image) {
                    setStage('configure');
                    return;
                }

                const controller = new AbortController();
                request.current = controller;
                const metadata = await api(`/api/v1/organizations/${organizationId}/image`, {
                    searchParams: { image },
                    signal: controller.signal
                }).json(schemas.zLongLinkMetadata);

                if (controller.signal.aborted) return;

                form.setValue('image', image);
                form.setValue('description', metadata.description ?? '');
                form.setValue('envs', Object.fromEntries((metadata.environments ?? []).map(({ name }) => [name, ''])));
                form.clearErrors();
                setInspection({ source: image, metadata });
                setStage('configure');
            } catch (error) {
                if (!request.current?.signal.aborted) throw error;
            }
        },
        () =>
            form.setError('root', {
                message:
                    stage === 'image'
                        ? 'Could not inspect the image. Please try again.'
                        : 'Could not create the Solution. Please try again.'
            })
    );

    return (
        <IllustratedForm
            form={form}
            title="Create solution"
            heading={stage === 'image' ? 'Create solution' : 'Configure solution'}
            onClose={onClose}
            pending={pending}
            image={{
                src: stage === 'image' ? '/images/solution.png' : '/images/nametag.png',
                width: stage === 'image' ? 272 : 1448,
                height: stage === 'image' ? 279 : 1086
            }}
            onSubmit={(event) => {
                event.preventDefault();
                startSubmission(async () => {
                    await submit();
                });
            }}
            action={
                <Stack direction="horizontal" align="center" gap={2}>
                    {stage === 'configure' && (
                        <Button
                            type="button"
                            variant="outline"
                            disabled={pending}
                            onClick={() => {
                                form.clearErrors('root');
                                setStage('image');
                            }}
                        >
                            Back
                        </Button>
                    )}
                    <Button type="submit" disabled={pending}>
                        {stage === 'image' ? 'Inspect' : 'Create'}
                    </Button>
                </Stack>
            }
        >
            {stage === 'image' ? (
                <Stack gap={2} align="start">
                    <Field name="image" label="Image" id="solution-image">
                        <Input autoFocus placeholder="ghcr.io/longlink/dashboard:latest" />
                    </Field>
                    <Link disabled={pending} onClick={() => form.setValue('image', 'ghcr.io/xlonglink/sample:latest')}>
                        Use sample image
                    </Link>
                </Stack>
            ) : (
                <>
                    <Field name="name" label="Name" id="solution-name">
                        <Input autoFocus />
                    </Field>
                    <Field name="description" label="Description" id="solution-description">
                        <Input />
                    </Field>
                    {inspection?.metadata.environments?.map((environment) => (
                        <Field
                            key={environment.name}
                            name={`envs.${environment.name}`}
                            id={`solution-env-${environment.name}`}
                            label={environment.name}
                        >
                            <Input type="password" placeholder={environment.description ?? undefined} />
                        </Field>
                    ))}
                </>
            )}
        </IllustratedForm>
    );
}
