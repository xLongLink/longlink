import { api } from '@/lib/api';
import { useApiError } from '@/lib/errors';
import { useConfirm } from '@xlonglink/core/hooks';
import { isPublicSolutionQuery } from '@/lib/react-query';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Field, Stack, Switch, StackItem } from '@xlonglink/core/ui';

/** Publishes or revokes anonymous read access without optimistic permission changes. */
export function SolutionVisibility({
    solution,
    invalidate
}: {
    solution: { id: string; name: string; public: boolean };
    invalidate: () => Promise<void>;
}) {
    const confirm = useConfirm();
    const client = useQueryClient();
    const reportError = useApiError();
    const mutation = useMutation({
        mutationFn: async (isPublic: boolean) => {
            await api.patch(`/api/v1/solutions/${solution.id}/visibility`, { json: { public: isPublic } });
        },
        onSuccess: async () => {
            await Promise.all([invalidate(), client.invalidateQueries({ predicate: isPublicSolutionQuery })]);
        },
        onError: reportError
    });

    return (
        <Stack direction="horizontal" gap={2} align="center" justify="end">
            <StackItem size="static">
                <Field id={`visibility-${solution.id}`}>
                    <Switch
                        size="sm"
                        value={solution.public}
                        disabled={mutation.isPending}
                        aria-label={`Public access for ${solution.name}`}
                        onChange={(isPublic) => {
                            if (!isPublic) {
                                mutation.mutate(false);

                                return;
                            }

                            confirm({
                                title: 'Make solution public',
                                description: `Anyone can discover ${solution.name} and read its live data without signing in.`,
                                actionLabel: 'Make public',
                                onAction: async () => {
                                    await mutation.mutateAsync(true);
                                }
                            });
                        }}
                    />
                </Field>
            </StackItem>
            <label htmlFor={`visibility-${solution.id}`}>{solution.public ? 'Public' : 'Private'}</label>
        </Stack>
    );
}
