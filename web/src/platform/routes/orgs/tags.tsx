import { useMutation } from '@tanstack/react-query';
import { useConfirm } from '@xlonglink/core/hooks';
import { Button, Dropdown, type DropdownItem, Icon, Stack, TableCell, TableRow, Text } from '@xlonglink/core/ui';
import type { z } from 'zod';

import { api } from '@/lib/api';
import { useApiError } from '@/lib/errors';
import type { zOrganizationTagResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useSelection } from '@/lib/hooks/use-selection';
import { SettingsTable } from '@/platform/components/settings-table';
import { TagForm } from '@/platform/routes/orgs/dialogs/tag-form';

type Tag = z.output<typeof zOrganizationTagResponse>;
type TagAction = { kind: 'create' } | { kind: 'edit'; tag: Tag };

function useTabActions(base: string, tagCount: number) {
    const confirm = useConfirm();
    const [action, setAction, closeAction] = useSelection<TagAction>();
    const path = `${base}/tags`;
    const refreshTags = useApiInvalidation(path);
    const refreshSolutions = useApiInvalidation(`${base}/solutions`);
    const reportError = useApiError();
    const move = useMutation({
        mutationFn: async ({ id, direction }: { id: string; direction: 'up' | 'down' }) => {
            await api.post(`${path}/${id}/move`, { json: { direction } });
            await refreshTags();
        },
        onError: reportError,
        retry: false,
        networkMode: 'always'
    });

    function actions(tag: Tag, index: number): DropdownItem[] {
        if (move.isPending) return [];
        return [
            { label: 'Edit', icon: 'pencil', onClick: () => setAction({ kind: 'edit', tag }) },
            {
                label: 'Move Up',
                icon: 'arrow-up',
                disabled: index === 0,
                onClick: () => move.mutate({ id: tag.id, direction: 'up' })
            },
            {
                label: 'Move Down',
                icon: 'arrow-down',
                disabled: index === tagCount - 1,
                onClick: () => move.mutate({ id: tag.id, direction: 'down' })
            },
            {
                label: 'Delete',
                icon: 'trash',
                variant: 'destructive',
                onClick: () =>
                    confirm({
                        title: 'Delete tab',
                        description: `Delete tab ${tag.name}? Solutions will not be deleted and will keep their other tags.`,
                        actionLabel: 'Delete',
                        actionVariant: 'destructive',
                        onAction: async () => {
                            await api.delete(`${path}/${tag.id}`);
                            await Promise.all([refreshTags(), refreshSolutions()]);
                        }
                    })
            }
        ];
    }

    return { action, setAction, closeAction, actions, refreshTags, path };
}

export default function TabsSection({ base, tags, canMaintain }: { base: string; tags: Tag[]; canMaintain: boolean }) {
    const { action, setAction, closeAction, refreshTags, actions, path } = useTabActions(base, tags.length);
    return (
        <>
            <SettingsTable
                title="Tabs"
                level={3}
                columns={canMaintain ? 2 : 1}
                action={
                    canMaintain && (
                        <Button size="sm" onClick={() => setAction({ kind: 'create' })}>
                            New tab
                        </Button>
                    )
                }
            >
                {tags.map((tag, index) => (
                    <TableRow key={tag.id}>
                        <TableCell>
                            <Stack direction="horizontal" gap={2} align="center">
                                <Icon icon={tag.icon} size="sm" aria-hidden="true" />
                                <Text>{tag.name}</Text>
                            </Stack>
                        </TableCell>
                        {canMaintain && (
                            <TableCell align="end">
                                <Dropdown
                                    align="end"
                                    trigger={
                                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${tag.name}`}>
                                            <Icon icon="ellipsis" size="sm" />
                                        </Button>
                                    }
                                    items={actions(tag, index)}
                                />
                            </TableCell>
                        )}
                    </TableRow>
                ))}
            </SettingsTable>
            {action && (
                <TagForm
                    key={action.kind === 'create' ? 'create' : action.tag.id}
                    path={path}
                    tag={action.kind === 'create' ? null : action.tag}
                    onClose={closeAction}
                    onSaved={refreshTags}
                />
            )}
        </>
    );
}
