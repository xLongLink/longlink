import type { z } from 'zod';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/errors';
import { useConfirm } from '@xlonglink/core/hooks';
import { useSelection } from '@/lib/hooks/use-selection';
import { TagForm } from '@/platform/routes/orgs/dialogs/tag-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { zOrganizationTagResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import {
    Icon,
    Text,
    Empty,
    Stack,
    Table,
    Button,
    Heading,
    Dropdown,
    TableRow,
    Separator,
    TableBody,
    TableCell,
    type DropdownItem
} from '@xlonglink/core/ui';

type Tag = z.output<typeof zOrganizationTagResponse>;
type TagAction = { kind: 'create' } | { kind: 'edit'; tag: Tag };
function useTabMutations(base: string) {
    const confirm = useConfirm();
    const client = useQueryClient();
    const [action, setAction, closeAction] = useSelection<TagAction>();
    const reportError = useApiError();

    async function refreshTags() {
        await client.invalidateQueries({ queryKey: ['api', `${base}/tags`], exact: true });
    }

    const move = useMutation({
        mutationFn: async ({ id, direction }: { id: string; direction: 'up' | 'down' }) => {
            await api.post(`${base}/tags/${id}/move`, { json: { direction } });
            await refreshTags();
        },
        onError: reportError,
        retry: false,
        networkMode: 'always'
    });

    return { move, action, setAction, closeAction, refreshTags, confirm, client };
}

function useTabActions(base: string, tags: Tag[]) {
    const { move, action, setAction, closeAction, refreshTags, confirm, client } = useTabMutations(base);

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
                disabled: index === tags.length - 1,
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
                            await api.delete(`${base}/tags/${tag.id}`);
                            await Promise.all([
                                refreshTags(),
                                client.invalidateQueries({ queryKey: ['api', `${base}/solutions`], exact: true })
                            ]);
                        }
                    })
            }
        ];
    }

    return { action, setAction, closeAction, actions, refreshTags };
}

function TabTable({
    tags,
    canMaintain,
    state
}: {
    tags: Tag[];
    canMaintain: boolean;
    state: ReturnType<typeof useTabActions>;
}) {
    const { actions } = state;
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
                {tags.length === 0 && (
                    <TableRow>
                        <TableCell colSpan={canMaintain ? 2 : 1} align="center">
                            <Empty title="No data" />
                        </TableCell>
                    </TableRow>
                )}
            </TableBody>
        </Table>
    );
}

export default function TabsSection({ base, tags, canMaintain }: { base: string; tags: Tag[]; canMaintain: boolean }) {
    const state = useTabActions(base, tags);
    const { action, setAction, closeAction, refreshTags } = state;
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
            <TabTable tags={tags} canMaintain={canMaintain} state={state} />
            {action && (
                <TagForm
                    key={action.kind === 'create' ? 'create' : action.tag.id}
                    base={base}
                    tag={action.kind === 'create' ? null : action.tag}
                    onClose={closeAction}
                    onSuccess={async () => {
                        await refreshTags();
                        closeAction();
                    }}
                />
            )}
        </Stack>
    );
}
