import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Field, Input, Stack } from '@xlonglink/core/ui';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ContainerSketch } from '@/components/svg/container';
import { SettingsSketch } from '@/components/svg/settings';
import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { IllustratedForm } from '@/platform/components/illustrated-form';

interface Props {
    organizationId: string;
    workspace?: string;
    onSaved: (solutionId?: string) => Promise<void>;
    onClose: () => void;
}

type Metadata = z.output<typeof schemas.zLongLinkMetadata>;

function creationSchema(metadata?: Metadata) {
    const { name, description, envs } = schemas.zSolutionCreate.shape;
    return schemas.zSolutionCreate
        .extend({
            image: z.string().trim().min(1),
            name: metadata ? z.string().trim().pipe(name) : z.string(),
            description: metadata ? description.unwrap().unwrap() : z.string(),
            envs: envs.unwrap()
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

/** Owns image inspection and configuration for one creation attempt. */
export default function CreateSolution({ organizationId, workspace, onSaved, onClose }: Props) {
    const [configuring, setConfiguring] = useState(false);
    const [inspection, setInspection] = useState<{ source: string; metadata: Metadata }>();
    const metadata = configuring ? inspection?.metadata : undefined;
    const form = useForm({
        resolver: zodResolver(creationSchema(metadata)),
        defaultValues: { image: '', name: workspace?.slice(0, 100) ?? '', description: '', envs: {} }
    });
    const request = useRef<AbortController | null>(null);

    useEffect(() => () => request.current?.abort(), []);

    async function inspect(image: string) {
        if (inspection?.source !== image) {
            request.current = new AbortController();
            const result = await inspectImage(organizationId, image, request.current.signal);
            if (!result) return;
            form.setValue('image', image);
            form.setValue('description', result.description ?? '');
            form.setValue('envs', Object.fromEntries((result.environments ?? []).map(({ name }) => [name, ''])));
            setInspection({ source: image, metadata: result });
        }
        setConfiguring(true);
    }

    async function submit(json: z.output<typeof schemas.zSolutionCreate>) {
        if (!metadata) return await inspect(json.image);
        if (json.image !== inspection?.source) return;
        const response = await api.post(`/api/v1/organizations/${organizationId}/solutions`, { json });
        const id = z.uuid().safeParse(response.headers.get('X-Solution-Id'));
        await onSaved(id.data);
        onClose();
    }

    function back() {
        form.clearErrors();
        setConfiguring(false);
    }

    const pending = form.formState.isSubmitting;
    return (
        <IllustratedForm
            form={form}
            title="Create solution"
            heading={metadata ? 'Configure solution' : workspace ? `Create solution for ${workspace}` : undefined}
            onClose={onClose}
            illustration={metadata ? <SettingsSketch /> : <ContainerSketch />}
            onSubmit={submit}
            errorMessage={
                metadata
                    ? 'Could not create the Solution. Please try again.'
                    : 'Could not inspect the image. Please try again.'
            }
            action={
                metadata ? (
                    <Stack direction="horizontal" align="center" gap={2}>
                        <Button type="button" variant="outline" disabled={pending} onClick={back}>
                            Back
                        </Button>
                        <Button type="submit" disabled={pending}>
                            Create
                        </Button>
                    </Stack>
                ) : (
                    'Inspect'
                )
            }
        >
            {metadata ? (
                <Configuration metadata={metadata} />
            ) : (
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
            )}
        </IllustratedForm>
    );
}

function Configuration({ metadata }: { metadata: Metadata }) {
    return (
        <>
            <Field name="name" label="Name" id="solution-name">
                <Input autoFocus />
            </Field>
            <Field name="description" label="Description" id="solution-description">
                <Input />
            </Field>
            {metadata.environments?.map((environment) => (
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
