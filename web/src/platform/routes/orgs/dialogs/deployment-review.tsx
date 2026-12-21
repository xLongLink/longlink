import type { z } from 'zod';
import { api } from '@/lib/api';
import { useEffect, useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSubmit } from '@/lib/hooks/use-submit';
import { environmentInput } from './environment-input';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { IllustratedForm } from '@/platform/components/illustrated-form';
import type { Solution } from '@/platform/hooks/use-organization-solutions';
import { useForm, useWatch, Controller, type ResolverResult } from 'react-hook-form';
import { Box, Field, Icon, Text, Input, Stack, Button, Checkbox } from '@xlonglink/core/ui';

export type DeploymentSolution = Pick<Solution, 'id' | 'name'>;

interface DeploymentReviewProps {
    item: DeploymentSolution;
    onSaved: () => Promise<void>;
    onClose: () => void;
}

interface DeploymentDraft {
    envs: Record<string, { value?: string; removed?: boolean }>;
}

function environmentEdits(envs: DeploymentDraft['envs']): Record<string, string | null> {
    const edits: [string, string | null][] = [];
    for (const [name, { value, removed }] of Object.entries(envs)) {
        if (removed === true) edits.push([name, null]);
        else if (value !== undefined) edits.push([name, value]);
    }
    return Object.fromEntries(edits);
}

/** Abbreviates digest references for release comparison while preserving tag-only images. */
function imageDigest(image: string) {
    // Keep the first twelve digest characters without changing authoritative image values.
    return /@(?<digest>sha256:[a-f0-9]{12})[a-f0-9]*$/u.exec(image)?.groups?.digest ?? image;
}

function useCandidate(item: DeploymentSolution) {
    const formId = useId();

    // Keep inspection attempt-local, cancel on unmount, and never refresh beneath an edited draft.
    const path = `/api/v1/solutions/${item.id}/update`;

    const {
        data: candidate,
        isPending,
        refetch
    } = useQuery({
        queryKey: ['api', path, formId],
        queryFn: async ({ signal }) => await api(path, { signal }).json(schemas.zSolutionUpdateCheck),
        gcTime: 0,
        staleTime: Infinity,
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false
    });
    return { candidate, isPending, refetch, path };
}

type Candidate = NonNullable<ReturnType<typeof useCandidate>['candidate']>;

function useDeploymentForm(candidate: Candidate | undefined) {
    // Preserve configured required secrets, and require values for new required environments.
    function isMissingRequired(
        environment: z.output<typeof schemas.zEnvironmentMetadata>,
        draft: DeploymentDraft['envs'][string] | undefined
    ) {
        if (!environment.required) return false;
        if (draft?.removed === true) return true;
        if (draft?.value !== undefined) return !draft.value.trim();
        return candidate?.configured_envs.includes(environment.name) !== true;
    }

    const form = useForm<DeploymentDraft>({
        mode: 'onChange',
        defaultValues: { envs: {} },
        resolver: (values): ResolverResult<DeploymentDraft> => {
            const errors = Object.fromEntries(
                (candidate?.metadata.environments ?? [])
                    .filter((environment) => isMissingRequired(environment, values.envs[environment.name]))
                    .map(
                        (environment) =>
                            [
                                environment.name,
                                { value: { type: 'required', message: 'Please complete this field.' } }
                            ] as const
                    )
            );
            if (Object.keys(errors).length > 0) return { values: {}, errors: { envs: errors } };
            return { values, errors: {} };
        }
    });
    const { trigger } = form;
    useEffect(() => {
        if (candidate) void trigger();
    }, [candidate, trigger]);
    const envs = useWatch({ control: form.control, name: 'envs' });

    const hasChanges =
        candidate?.metadata.image !== candidate?.current_image || Object.keys(environmentEdits(envs)).length > 0;
    return { form, envs, hasChanges };
}

type DeploymentForm = ReturnType<typeof useDeploymentForm>;

function VersionChange({ candidate }: { candidate: Candidate }) {
    return (
        <Stack direction="horizontal" align="center" gap={3}>
            <Box width="50%">
                <Text font="mono" size="sm" align="center" tone="muted">
                    {(candidate.current_version ?? '') || imageDigest(candidate.current_image)}
                </Text>
            </Box>
            <Icon icon="arrow-right" tone="muted" aria-hidden="true" />
            <Box width="50%">
                <Text font="mono" size="sm" align="center">
                    {(candidate.metadata.version ?? '') || imageDigest(candidate.metadata.image)}
                </Text>
            </Box>
        </Stack>
    );
}

function secretPlaceholder(configured: boolean, isRemoved: boolean, description: string) {
    if (isRemoved) return 'Will be removed';
    if (configured) return 'Configured: preserve existing value';
    return description || 'Enter value';
}

interface EnvironmentFieldProps {
    environment: z.output<typeof schemas.zEnvironmentMetadata>;
    configured: boolean;
    state: DeploymentForm;
}

function EnvironmentField({ environment, configured, state }: EnvironmentFieldProps) {
    const { form, envs } = state;
    const isRemoved = envs[environment.name]?.removed === true;
    const required = environment.required && (!configured || isRemoved);
    const description = environment.description ?? '';

    // Configured secrets remain hidden; blank untouched inputs preserve them.
    return (
        <Stack gap={2}>
            <Controller
                name={`envs.${environment.name}.value`}
                control={form.control}
                render={({ field, fieldState }) => {
                    const placeholder = secretPlaceholder(configured, isRemoved, description);
                    return (
                        <Field
                            id={field.name}
                            label={environment.name}
                            description={description || undefined}
                            error={fieldState.error?.message}
                            required={required}
                        >
                            <Input
                                ref={field.ref}
                                onChange={(event) => field.onChange(event)}
                                onBlur={() => field.onBlur()}
                                {...environmentInput}
                                value={field.value ?? ''}
                                disabled={isRemoved}
                                aria-required={required || undefined}
                                placeholder={placeholder}
                            />
                        </Field>
                    );
                }}
            />
            {configured && !environment.required && (
                <Field
                    name={`envs.${environment.name}.removed`}
                    id={`remove-${environment.name}`}
                    label={`Remove ${environment.name}`}
                >
                    <Checkbox readOnly={form.formState.isSubmitting} />
                </Field>
            )}
        </Stack>
    );
}

function ReviewFields({ candidate, state }: { candidate: Candidate; state: DeploymentForm }) {
    return (
        <>
            <VersionChange candidate={candidate} />
            {candidate.metadata.environments?.map((environment) => (
                <EnvironmentField
                    key={environment.name}
                    environment={environment}
                    configured={candidate.configured_envs.includes(environment.name)}
                    state={state}
                />
            ))}
        </>
    );
}

function useDeployment({ item, onSaved, onClose }: DeploymentReviewProps) {
    const { candidate, isPending, refetch, path } = useCandidate(item);
    const state = useDeploymentForm(candidate);
    const { form } = state;
    async function updateSolution(values: DeploymentDraft) {
        if (!candidate) return;
        const edits = environmentEdits(values.envs);
        if (candidate.metadata.image === candidate.current_image && Object.keys(edits).length === 0) return;
        await api.post(path, {
            json: { envs: edits, expected_image: candidate.metadata.image, expected_revision_id: candidate.revision_id }
        });
        await onSaved();
        onClose();
    }

    const submit = useSubmit<DeploymentDraft>(updateSolution, () =>
        form.setError('root', { message: 'Could not update the Solution. Please try again.' })
    );
    return { candidate, isPending, refetch, state, submit };
}

/** Owns fresh inspection, the deployment draft, and submission for one review attempt. */
export default function DeploymentReview(props: DeploymentReviewProps) {
    const { item, onClose } = props;
    const { candidate, isPending, refetch, state, submit } = useDeployment(props);
    const { form, hasChanges } = state;
    // Keep version review and environment edits in the same revision-fenced form.
    return (
        <IllustratedForm
            form={form}
            title={`Update ${item.name}`}
            onClose={onClose}
            illustration="solution"
            onSubmit={form.handleSubmit(submit)}
            action={
                candidate ? (
                    <Button type="submit" disabled={!form.formState.isValid || !hasChanges}>
                        Update solution
                    </Button>
                ) : (
                    !isPending && (
                        <Button
                            type="button"
                            onClick={() => {
                                void refetch();
                            }}
                        >
                            Retry
                        </Button>
                    )
                )
            }
        >
            {candidate ? (
                <ReviewFields candidate={candidate} state={state} />
            ) : (
                <Text as="p" role="status">
                    {isPending ? 'Checking for updates…' : 'Could not check for updates.'}
                </Text>
            )}
        </IllustratedForm>
    );
}
