import { useMutation } from '@tanstack/react-query';
import { useConfirm } from '@xlonglink/core/hooks';
import {
    Button,
    Dropdown,
    type DropdownItem,
    Empty,
    Heading,
    Icon,
    Separator,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableRow,
    Text
} from '@xlonglink/core/ui';
import type { z } from 'zod';

import { api } from '@/lib/api';
import { useApiError } from '@/lib/errors';
import type { zOrganizationTagResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useSelection } from '@/lib/hooks/use-selection';
import { TagForm } from '@/platform/routes/orgs/dialogs/tag-form';

type Tag = z.output<typeof zOrganizationTagResponse>;
type TagAction = { kind: 'create' } | { kind: 'edit'; tag: Tag };

function useMoveTab(path: string, refreshTags: () => Promise<void>) {
    const reportError = useApiError();
    return useMutation({
        mutationFn: async ({ id, direction }: { id: string; direction: 'up' | 'down' }) => {
            await api.post(`${path}/${id}/move`, { json: { direction } });
            await refreshTags();
        },
        onError: reportError,
        retry: false,
        networkMode: 'always'
    });
}

function useTabActions(base: string, tagCount: number) {
    const confirm = useConfirm();
    const [action, setAction, closeAction] = useSelection<TagAction>();
    const path = `${base}/tags`;
    const refreshTags = useApiInvalidation(path);
    const refreshSolutions = useApiInvalidation(`${base}/solutions`);
    const move = useMoveTab(path, refreshTags);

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

function TabTable({ tags, actions }: { tags: Tag[]; actions?: (tag: Tag, index: number) => DropdownItem[] }) {
    return (
        <Table wrap>
            <TableBody>
                {tags.map((tag, index) => (
                    <TableRow key={tag.id}>
                        <TableCell>
                            <Stack direction="horizontal" gap={2} align="center">
                                <Icon icon={tag.icon} size="sm" aria-hidden="true" />
                                <Text>{tag.name}</Text>
                            </Stack>
                        </TableCell>
                        {actions && (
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
                {tags.length === 0 && (
                    <TableRow>
                        <TableCell colSpan={actions ? 2 : 1} align="center">
                            <Empty title="No data" />
                        </TableCell>
                    </TableRow>
                )}
            </TableBody>
        </Table>
    );
}

export default function TabsSection({ base, tags, canMaintain }: { base: string; tags: Tag[]; canMaintain: boolean }) {
    const { action, setAction, closeAction, refreshTags, actions, path } = useTabActions(base, tags.length);
    return (
        <Stack gap={0}>
            <Stack gap={3}>
                <Stack gap={2} direction="horizontal" justify="between" align="center" wrap="wrap">
                    <Heading level={3} size={4}>
                        Tabs
                    </Heading>
                    {canMaintain && (
                        <Button size="sm" onClick={() => setAction({ kind: 'create' })}>
                            New tab
                        </Button>
                    )}
                </Stack>
                <Separator />
            </Stack>
            <TabTable tags={tags} actions={canMaintain ? actions : undefined} />
            {action && (
                <TagForm
                    key={action.kind === 'create' ? 'create' : action.tag.id}
                    path={path}
                    tag={action.kind === 'create' ? null : action.tag}
                    onClose={closeAction}
                    onSaved={refreshTags}
                />
            )}
        </Stack>
    );
}
