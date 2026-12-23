import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Field, Input, Stack } from '@xlonglink/core/ui';
import { type SyntheticEvent, useEffect, useRef, useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ContainerSketch } from '@/components/svg/container';
import { SettingsSketch } from '@/components/svg/settings';
import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useSubmit } from '@/lib/hooks/use-submit';
import { IllustratedForm } from '@/platform/components/illustrated-form';

interface Props {
    organizationId: string;
    onSaved: () => Promise<void>;
    onClose: () => void;
}

type Metadata = z.output<typeof schemas.zLongLinkMetadata>;

function creationSchema(metadata?: Metadata) {
    return schemas.zSolutionCreate
        .extend({
            image: z.string().trim().min(1),
            name: z.string().trim().pipe(schemas.zSolutionCreate.shape.name),
            description: schemas.zSolutionCreate.shape.description.unwrap().unwrap(),
            envs: schemas.zSolutionCreate.shape.envs.unwrap()
        })
        .superRefine((values, context) => {
            for (const environment of metadata?.environments ?? []) {
                if (environment.required && !values.envs[environment.name]?.trim()) {
                    context.addIssue({
                        code: 'custom',
                        path: ['envs', environment.name],
                        message: 'Please complete this field.'
                    });
                }
            }
        })
        .transform((data) => ({
            ...data,
            description: data.description || null,
            envs: Object.fromEntries(Object.entries(data.envs).filter(([, value]) => value !== ''))
        }));
}

async function inspectImage(organizationId: string, image: string, signal: AbortSignal) {
    try {
        const metadata = await api(`/api/v1/organizations/${organizationId}/image`, {
            searchParams: { image },
            signal
        }).json(schemas.zLongLinkMetadata);
        if (!signal.aborted) return metadata;
    } catch (error) {
        if (!signal.aborted) throw error;
    }
    return null;
}

function useCreation({ organizationId, onSaved, onClose }: Props) {
    const [stage, setStage] = useState<'image' | 'configure'>('image');
    const [inspection, setInspection] = useState<{ source: string; metadata: Metadata }>();
    const form = useForm({
        resolver: zodResolver(creationSchema(inspection?.metadata)),
        defaultValues: { image: '', name: '', description: '', envs: {} }
    });
    const request = useRef<AbortController | null>(null);

    useEffect(() => () => request.current?.abort(), []);

    async function inspect(image: string) {
        if (inspection?.source !== image) {
            request.current = new AbortController();
            const metadata = await inspectImage(organizationId, image, request.current.signal);
            if (!metadata) return;
            form.setValue('image', image);
            form.setValue('description', metadata.description ?? '');
            form.setValue('envs', Object.fromEntries((metadata.environments ?? []).map(({ name }) => [name, ''])));
            form.clearErrors();
            setInspection({ source: image, metadata });
        }
        setStage('configure');
    }

    const create = form.handleSubmit(async (json) => {
        if (!inspection || json.image !== inspection.source) return;
        await api.post(`/api/v1/organizations/${organizationId}/solutions`, { json });
        await onSaved();
        onClose();
    });

    const message =
        stage === 'image'
            ? 'Could not inspect the image. Please try again.'
            : 'Could not create the Solution. Please try again.';
    const submit = useSubmit(
        async () => {
            form.clearErrors('root');
            if (stage === 'configure') await create();
            else if (await form.trigger('image', { shouldFocus: true })) await inspect(form.getValues('image').trim());
        },
        () => form.setError('root', { message })
    );

    const [pending, startSubmission] = useTransition();
    function onSubmit(event: SyntheticEvent<HTMLFormElement>) {
        event.preventDefault();
        startSubmission(submit);
    }

    function back() {
        form.clearErrors('root');
        setStage('image');
    }

    return { form, stage, metadata: inspection?.metadata, back, pending, onSubmit };
}

type Creation = ReturnType<typeof useCreation>;

function CreationActions({ stage, pending, back }: Pick<Creation, 'stage' | 'pending' | 'back'>) {
    return (
        <Stack direction="horizontal" align="center" gap={2}>
            {stage === 'configure' && (
                <Button type="button" variant="outline" disabled={pending} onClick={back}>
                    Back
                </Button>
            )}
            <Button type="submit" disabled={pending}>
                {stage === 'image' ? 'Inspect' : 'Create'}
            </Button>
        </Stack>
    );
}

function CreationFields({ stage, form, metadata, pending }: Pick<Creation, 'stage' | 'form' | 'metadata' | 'pending'>) {
    if (stage === 'image') {
        return (
            <Stack gap={2} align="start">
                <Field name="image" label="Image" id="solution-image">
                    <Input autoFocus placeholder="ghcr.io/longlink/dashboard:latest" />
                </Field>
                <Button
                    variant="link"
                    disabled={pending}
                    onClick={() => form.setValue('image', 'ghcr.io/xlonglink/sample:latest')}
                >
                    Use sample image
                </Button>
            </Stack>
        );
    }
    return (
        <>
            <Field name="name" label="Name" id="solution-name">
                <Input autoFocus />
            </Field>
            <Field name="description" label="Description" id="solution-description">
                <Input />
            </Field>
            {metadata?.environments?.map((environment) => (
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
    );
}

/** Owns image inspection and configuration for one creation attempt. */
export default function CreateSolution(props: Props) {
    const { stage, form, metadata, back, pending, onSubmit } = useCreation(props);
    return (
        <IllustratedForm
            form={form}
            title="Create solution"
            heading={stage === 'image' ? 'Create solution' : 'Configure solution'}
            onClose={props.onClose}
            pending={pending}
            illustration={stage === 'image' ? <ContainerSketch /> : <SettingsSketch />}
            onSubmit={onSubmit}
            action={<CreationActions stage={stage} back={back} pending={pending} />}
        >
            <CreationFields stage={stage} form={form} metadata={metadata} pending={pending} />
        </IllustratedForm>
    );
}
