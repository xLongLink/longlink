import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useConfirm } from '@xlonglink/core/hooks';
import { Field, Item, Stack, Switch } from '@xlonglink/core/ui';

import { api } from '@/lib/api';
import { useApiError } from '@/lib/errors';
import { isPublicSolutionQuery } from '@/lib/react-query';

/** Publishes or revokes anonymous read access without optimistic permission changes. */
interface VisibilityProps {
    solution: { id: string; name: string; public: boolean };
    invalidate: () => Promise<void>;
}

function useVisibility({ solution, invalidate }: VisibilityProps) {
    const client = useQueryClient();
    const reportError = useApiError();
    return useMutation({
        mutationFn: async (isPublic: boolean) => {
            await api.patch(`/api/v1/solutions/${solution.id}/visibility`, { json: { public: isPublic } });
        },
        onSuccess: async () => {
            await Promise.all([
                invalidate(),
                client.invalidateQueries({ predicate: (query) => isPublicSolutionQuery(query, solution.id) })
            ]);
        },
        onError: (error, isPublic) => {
            if (!isPublic) reportError(error);
        }
    });
}

export function SolutionVisibility(props: VisibilityProps) {
    const { solution } = props;
    const confirm = useConfirm();
    const mutation = useVisibility(props);
    return (
        <Stack direction="horizontal" gap={2} align="center" justify="end">
            <Item size="static">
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
            </Item>
            <label htmlFor={`visibility-${solution.id}`}>{solution.public ? 'Public' : 'Private'}</label>
        </Stack>
    );
}
