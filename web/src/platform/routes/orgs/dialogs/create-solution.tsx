import { z } from 'zod';
import { api } from '@/lib/api';
import { useForm } from 'react-hook-form';
import { useSubmit } from '@/lib/hooks/use-submit';
import { zodResolver } from '@hookform/resolvers/zod';
import { Field, Input, Stack, Button } from '@xlonglink/core/ui';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useEffect, useRef, useState, useTransition } from 'react';
import { IllustratedForm } from '@/platform/components/illustrated-form';

interface Props {
    organizationId: string;
    onSaved: () => Promise<void>;
    onClose: () => void;
}

function useSolutionDraft() {
    const [stage, setStage] = useState<'image' | 'configure'>('image');
    const [inspection, setInspection] = useState<{
        source: string;
        metadata: z.output<typeof schemas.zLongLinkMetadata>;
    }>();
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
    return { form, inspection, setInspection, stage, setStage };
}

type Draft = ReturnType<typeof useSolutionDraft>;

function useInspection(organizationId: string, { form, inspection, setInspection, setStage }: Draft) {
    const request = useRef<AbortController | null>(null);

    // Cancel an unfinished inspection when the dialog's attempt ends.
    useEffect(() => () => request.current?.abort(), []);

    function configure(image: string, metadata: z.output<typeof schemas.zLongLinkMetadata>) {
        form.setValue('image', image);
        form.setValue('description', metadata.description ?? '');
        form.setValue('envs', Object.fromEntries((metadata.environments ?? []).map(({ name }) => [name, ''])));
        form.clearErrors();
        setInspection({ source: image, metadata });
        setStage('configure');
    }

    async function inspect(image: string) {
        const controller = new AbortController();
        request.current = controller;
        try {
            const metadata = await api(`/api/v1/organizations/${organizationId}/image`, {
                searchParams: { image },
                signal: controller.signal
            }).json(schemas.zLongLinkMetadata);

            if (controller.signal.aborted) return;

            configure(image, metadata);
        } catch (error) {
            if (!controller.signal.aborted) throw error;
        }
    }

    return async () => {
        if (!(await form.trigger('image', { shouldFocus: true }))) return;
        const image = form.getValues('image').trim();

        if (inspection?.source === image) {
            setStage('configure');
            return;
        }
        await inspect(image);
    };
}

function useCreation({ organizationId, onSaved, onClose }: Props, draft: Draft) {
    const { form, inspection, stage } = draft;
    const inspect = useInspection(organizationId, draft);
    return useSubmit<Draft['stage']>(
        async (step) => {
            form.clearErrors('root');

            if (step === 'configure') {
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

            await inspect();
        },
        () =>
            form.setError('root', {
                message:
                    stage === 'image'
                        ? 'Could not inspect the image. Please try again.'
                        : 'Could not create the Solution. Please try again.'
            })
    );
}

function CreationActions({ draft, pending }: { draft: Draft; pending: boolean }) {
    const { form, stage, setStage } = draft;
    return (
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
    );
}

function CreationFields({ draft, pending }: { draft: Draft; pending: boolean }) {
    const { stage, form, inspection } = draft;
    return (
        <>
            {' '}
            {stage === 'image' ? (
                <Stack gap={2} align="start">
                    <Field name="image" label="Image" id="solution-image">
                        <Input autoFocus placeholder="ghcr.io/longlink/dashboard:latest" />
                    </Field>
                    <Button
                        variant="link"
                        size={null}
                        disabled={pending}
                        onClick={() => form.setValue('image', 'ghcr.io/xlonglink/sample:latest')}
                    >
                        Use sample image
                    </Button>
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
        </>
    );
}

/** Owns image inspection and configuration for one creation attempt. */
export default function CreateSolution(props: Props) {
    const draft = useSolutionDraft();
    const { stage, form } = draft;
    const [pending, startSubmission] = useTransition();
    const submit = useCreation(props, draft);
    return (
        <IllustratedForm
            form={form}
            title="Create solution"
            heading={stage === 'image' ? 'Create solution' : 'Configure solution'}
            onClose={props.onClose}
            pending={pending}
            illustration={stage === 'image' ? 'solution' : 'settings'}
            onSubmit={(event) => {
                event.preventDefault();
                startSubmission(async () => {
                    await submit(stage);
                });
            }}
            action={<CreationActions draft={draft} pending={pending} />}
        >
            <CreationFields draft={draft} pending={pending} />
        </IllustratedForm>
    );
}
