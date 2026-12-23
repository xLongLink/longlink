import { useConfirm } from '@xlonglink/core/hooks';
import { Button, Dropdown, type DropdownItem, Icon, Stack, TableCell, TableRow, Text } from '@xlonglink/core/ui';
import type { z } from 'zod';

import { api } from '@/lib/api';
import type { zOrganizationTagResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useSelection } from '@/lib/hooks/use-selection';
import { SettingsTable } from '@/platform/components/settings-table';
import { useAction } from '@/platform/hooks/use-action';
import { TagForm } from '@/platform/routes/orgs/dialogs/tag-form';

type Tag = z.output<typeof zOrganizationTagResponse>;

export default function TabsSection({ base, tags, canMaintain }: { base: string; tags: Tag[]; canMaintain: boolean }) {
    const confirm = useConfirm();
    const [editor, edit, close] = useSelection<{ tag: Tag | null }>();
    const path = `${base}/tags`;
    const refreshTags = useApiInvalidation(path);
    const refreshSolutions = useApiInvalidation(`${base}/solutions`);
    const { isPending, run } = useAction();

    function move(id: string, direction: 'up' | 'down') {
        run(async () => {
            await api.post(`${path}/${id}/move`, { json: { direction } });
            await refreshTags();
        });
    }

    function deleteTab(tag: Tag) {
        confirm({
            title: 'Delete tab',
            description: `Delete tab ${tag.name}? Solutions will not be deleted and will keep their other tags.`,
            actionLabel: 'Delete',
            actionVariant: 'destructive',
            onAction: async () => {
                await api.delete(`${path}/${tag.id}`);
                await Promise.all([refreshTags(), refreshSolutions()]);
            }
        });
    }

    function actions(tag: Tag, index: number): DropdownItem[] {
        if (isPending) return [];
        return [
            { label: 'Edit', icon: 'pencil', onClick: () => edit({ tag }) },
            { label: 'Move Up', icon: 'arrow-up', disabled: index === 0, onClick: () => move(tag.id, 'up') },
            {
                label: 'Move Down',
                icon: 'arrow-down',
                disabled: index === tags.length - 1,
                onClick: () => move(tag.id, 'down')
            },
            { label: 'Delete', icon: 'trash', variant: 'destructive', onClick: () => deleteTab(tag) }
        ];
    }

    return (
        <>
            <SettingsTable
                title="Tabs"
                level={3}
                columns={canMaintain ? 2 : 1}
                action={
                    canMaintain && (
                        <Button size="sm" onClick={() => edit({ tag: null })}>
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
            {editor && (
                <TagForm
                    key={editor.tag?.id ?? 'create'}
                    path={path}
                    tag={editor.tag}
                    onClose={close}
                    onSaved={refreshTags}
                />
            )}
        </>
    );
}
