import { useConfirm } from '@xlonglink/core/hooks';
import { Button, Empty, Heading, Separator, Stack, Table, TableBody, TableCell, TableRow } from '@xlonglink/core/ui';

import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import { useSelection } from '@/lib/hooks/use-selection';
import { RegistryForm } from '@/platform/routes/orgs/dialogs/registry-form';

interface RegistryTableProps {
    path: string;
    canMaintain: boolean;
    connections: ReturnType<typeof schemas.zRegistryResponse.parse>[];
    invalidate: () => Promise<void>;
}

function RegistryTable({ connections, invalidate, path, canMaintain }: RegistryTableProps) {
    const confirm = useConfirm();
    return (
        <Table wrap>
            <TableBody>
                {connections.map((row) => (
                    <TableRow key={row.id}>
                        <TableCell>{row.host}</TableCell>
                        <TableCell>{row.username}</TableCell>
                        {canMaintain && (
                            <TableCell align="end">
                                <Button
                                    size="sm"
                                    variant="destructive"
                                    onClick={() =>
                                        confirm({
                                            title: 'Delete registry',
                                            description: `Delete ${row.username} (${row.host})? Connections used by retained Solution revisions cannot be deleted.`,
                                            actionLabel: 'Delete',
                                            actionVariant: 'destructive',
                                            onAction: async () => {
                                                await api.delete(`${path}/${row.id}`);
                                                await invalidate();
                                            }
                                        })
                                    }
                                >
                                    Delete
                                </Button>
                            </TableCell>
                        )}
                    </TableRow>
                ))}
                {connections.length === 0 && (
                    <TableRow>
                        <TableCell colSpan={canMaintain ? 3 : 2} align="center">
                            <Empty title="No data" />
                        </TableCell>
                    </TableRow>
                )}
            </TableBody>
        </Table>
    );
}

/** Lists organization-owned registry connections without loading credentials. */
export default function Registries({ base, canMaintain }: { base: string; canMaintain: boolean }) {
    const path = `${base}/registries`;
    const [connections, invalidate] = useApi(path, schemas.zRegistryResponse.array());
    const [action, setAction, closeAction] = useSelection<symbol>();

    return (
        <>
            <Stack gap={0}>
                <Stack gap={4}>
                    <Stack gap={2} direction="horizontal" justify="between" align="center" wrap="wrap">
                        <Heading level={2}>Private registries</Heading>
                        {canMaintain && (
                            <Button size="sm" onClick={() => setAction((current) => current ?? Symbol('registry'))}>
                                Add registry
                            </Button>
                        )}
                    </Stack>
                    <Separator />
                </Stack>
                <RegistryTable
                    path={path}
                    canMaintain={canMaintain}
                    connections={connections}
                    invalidate={invalidate}
                />
            </Stack>
            {action && <RegistryForm path={path} onSaved={invalidate} onClose={closeAction} />}
        </>
    );
}
