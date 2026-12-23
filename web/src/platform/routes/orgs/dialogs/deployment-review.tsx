import { useQuery } from '@tanstack/react-query';
import { Box, Button, Checkbox, Field, Icon, Input, Stack, Text } from '@xlonglink/core/ui';
import { useEffect, useId, useMemo } from 'react';
import { Controller, type ResolverResult, useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';

import { ContainerSketch } from '@/components/svg/container';
import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useSubmit } from '@/lib/hooks/use-submit';
import { IllustratedForm } from '@/platform/components/illustrated-form';
import type { Solution } from '@/platform/hooks/use-organization-solutions';

export type DeploymentSolution = Pick<Solution, 'id' | 'name'>;
type Candidate = z.output<typeof schemas.zSolutionUpdateCheck>;

interface DeploymentReviewProps {
    item: DeploymentSolution;
    onSaved: () => Promise<void>;
    onClose: () => void;
}

interface DeploymentDraft {
    envs: Record<string, { value?: string; removed?: boolean }>;
}

function editValue(draft: DeploymentDraft['envs'][string]) {
    return draft.removed ? null : draft.value;
}

function deploymentEdits(candidate: Candidate, envs: DeploymentDraft['envs']) {
    const edits: [string, string | null][] = [];
    for (const [name, draft] of Object.entries(envs)) {
        const value = editValue(draft);
        if (value !== undefined) edits.push([name, value]);
    }
    if (edits.length === 0 && candidate.metadata.image === candidate.current_image) return null;
    return Object.fromEntries(edits);
}

/** Abbreviates digest references for release comparison while preserving tag-only images. */
function imageDigest(image: string) {
    // Keep the first twelve digest characters without changing authoritative image values.
    return /@(?<digest>sha256:[a-f0-9]{12})[a-f0-9]*$/u.exec(image)?.groups?.digest ?? image;
}

function useCandidate(solutionId: string) {
    const formId = useId();

    // Keep inspection attempt-local, cancel on unmount, and never refresh beneath an edited draft.
    const path = `/api/v1/solutions/${solutionId}/update`;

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
    function retry() {
        void refetch();
    }
    return { candidate, isPending, retry, path };
}

function useDeploymentForm(candidate: Candidate | undefined) {
    const configuredNames = useMemo(() => new Set(candidate?.configured_envs), [candidate?.configured_envs]);

    // Preserve configured required secrets, and require values for new required environments.
    function isMissingRequired(
        environment: z.output<typeof schemas.zEnvironmentMetadata>,
        draft: DeploymentDraft['envs'][string] | undefined
    ) {
        if (!environment.required) return false;
        if (draft?.removed === true) return true;
        if (draft?.value !== undefined) return !draft.value.trim();
        return !configuredNames.has(environment.name);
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
        candidate !== undefined &&
        (candidate.metadata.image !== candidate.current_image ||
            Object.values(envs).some((draft) => editValue(draft) !== undefined));
    return { form, envs, hasChanges, configuredNames };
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
    form: DeploymentForm['form'];
    configured: boolean;
    isRemoved: boolean;
}

function EnvironmentField({ environment, form, configured, isRemoved }: EnvironmentFieldProps) {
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
                                type="password"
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

/** Owns fresh inspection, the deployment draft, and submission for one review attempt. */
export default function DeploymentReview({ item, onSaved, onClose }: DeploymentReviewProps) {
    const { candidate, isPending, retry, path } = useCandidate(item.id);
    const { form, configuredNames, envs, hasChanges } = useDeploymentForm(candidate);

    async function updateSolution(values: DeploymentDraft) {
        if (!candidate) return;
        const edits = deploymentEdits(candidate, values.envs);
        if (edits === null) return;
        await api.post(path, {
            json: { envs: edits, expected_image: candidate.metadata.image, expected_revision_id: candidate.revision_id }
        });
        await onSaved();
        onClose();
    }

    const submit = useSubmit<DeploymentDraft>(updateSolution, () =>
        form.setError('root', { message: 'Could not update the Solution. Please try again.' })
    );

    return (
        <IllustratedForm
            form={form}
            title={`Update ${item.name}`}
            onClose={onClose}
            illustration={<ContainerSketch />}
            onSubmit={form.handleSubmit(submit)}
            action={
                candidate ? (
                    <Button type="submit" disabled={!form.formState.isValid || !hasChanges}>
                        Update solution
                    </Button>
                ) : (
                    !isPending && (
                        <Button type="button" onClick={retry}>
                            Retry
                        </Button>
                    )
                )
            }
        >
            {candidate ? (
                <>
                    <VersionChange candidate={candidate} />
                    {candidate.metadata.environments?.map((environment) => (
                        <EnvironmentField
                            key={environment.name}
                            environment={environment}
                            form={form}
                            configured={configuredNames.has(environment.name)}
                            isRemoved={envs[environment.name]?.removed === true}
                        />
                    ))}
                </>
            ) : (
                <Text as="p" role="status">
                    {isPending ? 'Checking for updates…' : 'Could not check for updates.'}
                </Text>
            )}
        </IllustratedForm>
    );
}
