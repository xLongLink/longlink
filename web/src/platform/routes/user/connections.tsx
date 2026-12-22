import { useSuspenseQueries } from '@tanstack/react-query';
import { useConfirm } from '@xlonglink/core/hooks';
import { Button, Heading, Separator, Stack, Text } from '@xlonglink/core/ui';

import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useNotification } from '@/lib/notifications';
import { apiQueryOptions } from '@/lib/react-query';
import { useAction } from '@/platform/hooks/use-action';

const tokensPath = '/api/v1/mcp/tokens';
const queries = [
    apiQueryOptions('/.well-known/oauth-protected-resource/api/v1/mcp', schemas.zResourceMetadata),
    apiQueryOptions(tokensPath, schemas.zTokenSummary.array()),
    apiQueryOptions('/api/v1/mcp/solutions', schemas.zSolutionChoice.array())
] as const;

type Connection = ReturnType<typeof schemas.zTokenSummary.parse>;

function ConnectionHeader({ isPending, onCopy }: { isPending: boolean; onCopy: () => void }) {
    return (
        <Stack gap={4}>
            <Stack direction="horizontal" wrap="wrap" align="center" justify="between">
                <Heading level={2} trim>
                    Connected apps
                </Heading>
                <Button
                    variant="outline"
                    size="sm"
                    disabled={isPending}
                    aria-busy={isPending || undefined}
                    onClick={onCopy}
                >
                    Copy MCP server URL
                </Button>
            </Stack>
            <Separator />
            <Text size="sm" tone="muted">
                Add this URL in your AI client, sign in, and choose the Solutions it can access.
            </Text>
        </Stack>
    );
}

function ConnectedApp({
    connection,
    isPending,
    onDisconnect
}: {
    connection: Connection;
    isPending: boolean;
    onDisconnect: () => Promise<void>;
}) {
    const confirm = useConfirm();
    return (
        <Stack direction="horizontal" wrap="wrap" justify="between" align="center">
            <Stack gap={1}>
                <Heading level={3} size={4}>
                    {connection.client_name}
                </Heading>
                <Text size="xs" tone="muted">
                    Expires {new Date(connection.expires_at).toLocaleDateString()}
                </Text>
            </Stack>
            <Button
                variant="outline"
                size="sm"
                disabled={isPending}
                onClick={() =>
                    confirm({
                        title: 'Disconnect app',
                        description: `Revoke ${connection.client_name}'s access to LongLink?`,
                        actionLabel: 'Disconnect',
                        actionVariant: 'destructive',
                        onAction: onDisconnect
                    })
                }
            >
                Disconnect
            </Button>
        </Stack>
    );
}

interface AppAccessProps {
    connection: Connection;
    names: ReadonlyMap<string, string>;
    isPending: boolean;
    onSave: (ids: FormDataEntryValue[]) => void;
}

function AppAccess({ connection, names, isPending, onSave }: AppAccessProps) {
    return (
        <form
            key={connection.solution_ids.join(',')}
            onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                onSave(data.getAll('solution'));
            }}
        >
            <fieldset disabled={isPending} className="flex flex-col gap-3">
                <legend className="mb-2 text-sm font-medium">Allowed Solutions</legend>
                {connection.solution_ids.map((id) => (
                    <label key={id} className="flex items-start gap-2 text-sm">
                        <input type="checkbox" name="solution" value={id} defaultChecked className="mt-1 shrink-0" />
                        {names.get(id) ?? 'Unavailable Solution'}
                    </label>
                ))}
                <Stack direction="horizontal" align="center" gap={3} wrap="wrap">
                    <Button type="submit" variant="outline" size="sm">
                        Save access
                    </Button>
                    <Text size="xs" tone="muted">
                        Reconnect in your AI client to add Solutions.
                    </Text>
                </Stack>
            </fieldset>
        </form>
    );
}

/** Manages account-level MCP connections without exposing bearer credentials. */
export default function Connections() {
    const [{ data: metadata }, { data: connections }, { data: solutions }] = useSuspenseQueries({ queries });
    const names = new Map(solutions.map(({ id, name }) => [id, name]));
    const invalidate = useApiInvalidation(tokensPath);
    const { isPending, run } = useAction();
    const notify = useNotification();

    function copyUrl() {
        run(async () => {
            await navigator.clipboard.writeText(metadata.resource);
            notify('Copied');
        });
    }

    async function updateAccess(id: string, ids: FormDataEntryValue[]) {
        const endpoint = `${tokensPath}/${id}`;
        await (ids.length === 0 ? api.delete(endpoint) : api.patch(endpoint, { json: { solution_ids: ids } }));
        await invalidate();
    }

    function saveAccess(id: string, ids: FormDataEntryValue[]) {
        run(async () => {
            await updateAccess(id, ids);
            notify(ids.length === 0 ? 'Disconnected' : 'Access updated');
        });
    }

    return (
        <Stack gap={6}>
            <ConnectionHeader isPending={isPending} onCopy={copyUrl} />
            {connections.length === 0 ? <Text size="sm">No connected apps.</Text> : null}
            {connections.map((connection) => (
                <Stack key={connection.id} gap={3}>
                    <ConnectedApp
                        connection={connection}
                        isPending={isPending}
                        onDisconnect={async () => await updateAccess(connection.id, [])}
                    />
                    <AppAccess
                        connection={connection}
                        names={names}
                        isPending={isPending}
                        onSave={(ids) => saveAccess(connection.id, ids)}
                    />
                    <Separator />
                </Stack>
            ))}
        </Stack>
    );
}
