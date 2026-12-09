import { z } from 'zod';
import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks/use-api';
import { Button } from '@/components/shadcn/button';
import { useNotification } from '@/lib/notifications';
import { useAction } from '@/platform/hooks/use-action';
import { Text } from '@/components/longlink/display/text';
import { Separator } from '@/components/shadcn/separator';
import { Stack } from '@/components/longlink/layout/stack';
import { Heading } from '@/components/longlink/display/heading';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useConfirm } from '@/components/longlink/hooks/use-confirm';

/** Manages account-level MCP connections without exposing bearer credentials. */
export default function Connections() {
    const [metadata] = useApi('/.well-known/oauth-protected-resource/api/v1/mcp', schemas.zResourceMetadata);
    const [connections, invalidate] = useApi('/api/v1/mcp/tokens', z.array(schemas.zTokenSummary));
    const [solutions] = useApi('/api/v1/mcp/solutions', z.array(schemas.zSolutionChoice));
    const { isPending, run } = useAction();
    const notify = useNotification();
    const confirm = useConfirm();

    return (
        <Stack gap={6}>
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
                        onClick={() => {
                            run(async () => {
                                await navigator.clipboard.writeText(metadata.resource);
                                notify('Copied');
                            });
                        }}
                    >
                        Copy MCP server URL
                    </Button>
                </Stack>
                <Separator />
                <Text size="sm" tone="muted">
                    Add this URL in your AI client, sign in, and choose the Solutions it can access.
                </Text>
            </Stack>
            {connections.length === 0 ? <Text size="sm">No connected apps.</Text> : null}
            {connections.map((connection) => (
                <Stack key={connection.id} gap={3}>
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
                                    onAction: async () => {
                                        await api.delete(`/api/v1/mcp/tokens/${connection.id}`);
                                        await invalidate();
                                    }
                                })
                            }
                        >
                            Disconnect
                        </Button>
                    </Stack>
                    <form
                        key={connection.solution_ids.join(',')}
                        onSubmit={(event) => {
                            event.preventDefault();
                            const data = new FormData(event.currentTarget);
                            const solutionIds = data.getAll('solution');
                            run(async () => {
                                if (solutionIds.length === 0) {
                                    await api.delete(`/api/v1/mcp/tokens/${connection.id}`);
                                } else {
                                    await api.patch(`/api/v1/mcp/tokens/${connection.id}`, {
                                        json: { solution_ids: solutionIds }
                                    });
                                }
                                await invalidate();
                                notify(solutionIds.length === 0 ? 'Disconnected' : 'Access updated');
                            });
                        }}
                    >
                        <fieldset disabled={isPending} className="flex flex-col gap-3">
                            <legend className="mb-2 text-sm font-medium">Allowed Solutions</legend>
                            {connection.solution_ids.map((id) => (
                                <label key={id} className="flex items-start gap-2 text-sm">
                                    <input
                                        type="checkbox"
                                        name="solution"
                                        value={id}
                                        defaultChecked
                                        className="mt-1 shrink-0"
                                    />
                                    {solutions.find((solution) => solution.id === id)?.name ?? 'Unavailable Solution'}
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
                    <Separator />
                </Stack>
            ))}
        </Stack>
    );
}
