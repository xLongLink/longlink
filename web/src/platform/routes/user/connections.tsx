import { useSuspenseQueries } from '@tanstack/react-query';
import { useConfirm } from '@xlonglink/core/hooks';
import { Button, CheckboxGroup, Field, Form, Heading, Separator, Stack, Text } from '@xlonglink/core/ui';

import { ApiConfirmationProvider } from '@/components/api';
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

function ConnectionHeader({ resource }: { resource: string }) {
    const notify = useNotification();
    const copy = useAction(async () => {
        await navigator.clipboard.writeText(resource);
        notify('Copied');
    });

    return (
        <Stack gap={4}>
            <Stack direction="horizontal" wrap="wrap" align="center" justify="between">
                <Heading level={2} trim>
                    Connected apps
                </Heading>
                <Button
                    variant="outline"
                    size="sm"
                    disabled={copy.isPending}
                    aria-busy={copy.isPending || undefined}
                    onClick={copy.run}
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

function ConnectedApp({ connection, names }: { connection: Connection; names: ReadonlyMap<string, string> }) {
    const confirm = useConfirm();
    const invalidate = useApiInvalidation(tokensPath);
    const notify = useNotification();

    async function updateAccess(ids: FormDataEntryValue[]) {
        const endpoint = `${tokensPath}/${connection.id}`;
        await (ids.length === 0 ? api.delete(endpoint) : api.patch(endpoint, { json: { solution_ids: ids } }));
        await invalidate();
    }

    const { run, isPending } = useAction(async (ids: FormDataEntryValue[]) => {
        await updateAccess(ids);
        notify(ids.length === 0 ? 'Disconnected' : 'Access updated');
    });

    function disconnect() {
        confirm({
            title: 'Disconnect app',
            description: `Revoke ${connection.client_name}'s access to LongLink?`,
            actionLabel: 'Disconnect',
            actionVariant: 'destructive',
            onAction: () => updateAccess([])
        });
    }

    return (
        <Stack gap={3}>
            <Stack direction="horizontal" wrap="wrap" justify="between" align="center">
                <Stack gap={1}>
                    <Heading level={3} size={4}>
                        {connection.client_name}
                    </Heading>
                    <Text size="xs" tone="muted">
                        Expires {new Date(connection.expires_at).toLocaleDateString()}
                    </Text>
                </Stack>
                <Button variant="outline" size="sm" disabled={isPending} onClick={disconnect}>
                    Disconnect
                </Button>
            </Stack>
            <Form
                key={connection.solution_ids.join(',')}
                onSubmit={(event) => {
                    event.preventDefault();
                    run(new FormData(event.currentTarget).getAll('solution'));
                }}
            >
                <Stack>
                    <Field name="solution" label="Allowed Solutions" disabled={isPending}>
                        <CheckboxGroup
                            defaultValue={connection.solution_ids}
                            options={connection.solution_ids.map((id) => ({
                                value: id,
                                label: names.get(id) ?? 'Unavailable Solution'
                            }))}
                        />
                    </Field>
                    <Stack direction="horizontal" align="center" gap={3} wrap="wrap">
                        <Button
                            type="submit"
                            variant="outline"
                            size="sm"
                            disabled={isPending}
                            aria-busy={isPending || undefined}
                        >
                            Save access
                        </Button>
                        <Text size="xs" tone="muted">
                            Reconnect in your AI client to add Solutions.
                        </Text>
                    </Stack>
                </Stack>
            </Form>
            <Separator />
        </Stack>
    );
}

/** Manages account-level MCP connections without exposing bearer credentials. */
export default function Connections() {
    const [{ data: metadata }, { data: connections }, { data: solutions }] = useSuspenseQueries({ queries });
    const names = new Map(solutions.map(({ id, name }) => [id, name]));

    return (
        <Stack gap={6}>
            <ConnectionHeader resource={metadata.resource} />
            {connections.length === 0 ? <Text size="sm">No connected apps.</Text> : null}
            {connections.map((connection) => (
                <ApiConfirmationProvider key={connection.id}>
                    <ConnectedApp connection={connection} names={names} />
                </ApiConfirmationProvider>
            ))}
        </Stack>
    );
}
