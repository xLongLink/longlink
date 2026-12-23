import { useConfirm } from '@xlonglink/core/hooks';
import { Button, TableCell, TableRow } from '@xlonglink/core/ui';

import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import { useSelection } from '@/lib/hooks/use-selection';
import { SettingsTable } from '@/platform/components/settings-table';
import { RegistryForm } from '@/platform/routes/orgs/dialogs/registry-form';

type Registry = ReturnType<typeof schemas.zRegistryResponse.parse>;

function RegistryRow({ row, onDelete }: { row: Registry; onDelete?: (registry: Registry) => void }) {
    return (
        <TableRow>
            <TableCell>{row.host}</TableCell>
            <TableCell>{row.username}</TableCell>
            {onDelete && (
                <TableCell align="end">
                    <Button size="sm" variant="destructive" onClick={() => onDelete(row)}>
                        Delete
                    </Button>
                </TableCell>
            )}
        </TableRow>
    );
}

/** Lists organization-owned registry connections without loading credentials. */
export default function Registries({ base, canMaintain }: { base: string; canMaintain: boolean }) {
    const path = `${base}/registries`;
    const [connections, invalidate] = useApi(path, schemas.zRegistryResponse.array());
    const [action, setAction, closeAction] = useSelection<symbol>();

    const confirm = useConfirm();

    function deleteRegistry(row: Registry) {
        confirm({
            title: 'Delete registry',
            description: `Delete ${row.username} (${row.host})? Connections used by retained Solution revisions cannot be deleted.`,
            actionLabel: 'Delete',
            actionVariant: 'destructive',
            onAction: async () => {
                await api.delete(`${path}/${row.id}`);
                await invalidate();
            }
        });
    }

    return (
        <>
            <SettingsTable
                title="Private registries"
                columns={canMaintain ? 3 : 2}
                action={
                    canMaintain && (
                        <Button size="sm" onClick={() => setAction((current) => current ?? Symbol('registry'))}>
                            Add registry
                        </Button>
                    )
                }
            >
                {connections.map((row) => (
                    <RegistryRow key={row.id} row={row} onDelete={canMaintain ? deleteRegistry : undefined} />
                ))}
            </SettingsTable>
            {action && <RegistryForm path={path} onSaved={invalidate} onClose={closeAction} />}
        </>
    );
}
