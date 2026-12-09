import { api } from '@/lib/api';
import { useState } from 'react';
import { AuthLayout } from './auth-layout';
import { useSubmit } from '@/lib/hooks/use-submit';
import { Button } from '@/components/shadcn/button';
import { Navigate, useSearchParams } from 'react-router';
import { Text } from '@/components/longlink/display/text';
import { Separator } from '@/components/shadcn/separator';
import { Stack } from '@/components/longlink/layout/stack';
import { useCurrentUser } from '@/platform/hooks/use-user';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Field, FieldError, FieldLabel } from '@/components/shadcn/field';
import { zConsent, zAuthorizationRedirect } from '@/lib/generated/platform-api-v1/zod.gen';

/** Reuses browser login before granting selected Solutions to an account-level connector. */
export default function McpAuthorization() {
    const [params] = useSearchParams();
    const { data: user, isLoading: loadingUser } = useCurrentUser();
    const query = params.toString();
    const [organization, setOrganization] = useState('');
    const [selected, setSelected] = useState<string[]>([]);

    const {
        data: consent,
        isLoading,
        error
    } = useQuery({
        queryKey: ['api', '/api/v1/mcp/consent', query, user?.id],
        queryFn: ({ signal }) => api(`/api/v1/mcp/consent?${query}`, { signal }).json(zConsent),
        enabled: !!user,
        retry: false
    });

    const decision = useMutation({
        networkMode: 'always',
        mutationFn: async (data: FormData) => {
            const choice = data.get('decision');

            if (choice !== 'allow' && choice !== 'deny') throw new Error('An explicit consent decision is required');

            // Preserve the validated request parameters and redirect contract.
            const result = await api
                .post('/api/v1/mcp/consent', {
                    json: {
                        ...Object.fromEntries(params),
                        approve: choice === 'allow',
                        organization_id: choice === 'allow' ? organization : null,
                        solution_ids: choice === 'allow' ? selected : []
                    }
                })
                .json(zAuthorizationRedirect);

            window.location.assign(result.url);
        }
    });
    const submit = useSubmit(decision.mutateAsync, () => undefined);

    // Preserve only this first-party approval route across password or provider login.
    if (loadingUser) return <title>Authorize MCP | LongLink</title>;

    if (!user) {
        return <Navigate replace to={`/login?${new URLSearchParams({ return_to: `/mcp/authorize?${query}` })}`} />;
    }

    return (
        <AuthLayout headingSize={3} title="Authorize MCP access" description={null}>
            <title>Authorize MCP | LongLink</title>
            <Separator />
            {isLoading ? <Text as="p">Loading authorization request…</Text> : null}
            {error ? <Text as="p">This authorization request is invalid.</Text> : null}
            {consent ? (
                <form
                    onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget, event.nativeEvent.submitter);
                        void submit(data);
                    }}
                    aria-busy={decision.isPending}
                >
                    <fieldset disabled={decision.isPending} className="contents">
                        <Stack gap={4}>
                            <Stack gap={2}>
                                <Text as="p">{consent.client_name} requests access to LongLink.</Text>
                                <details className="text-xs text-muted-foreground">
                                    <summary className="w-fit cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2">
                                        Connection details
                                    </summary>
                                    <Stack gap={2} paddingBlock={2}>
                                        <Text as="p" size="xs" tone="muted">
                                            Uses your current permissions. Expires after{' '}
                                            {Math.round(consent.expires_in / 86400)} days.
                                        </Text>
                                        <p className="break-all">{consent.redirect_uri}</p>
                                        <Text as="p" size="xs" tone="muted">
                                            Client names are self-reported. Approve only if you recognize this callback.
                                        </Text>
                                    </Stack>
                                </details>
                            </Stack>
                            <Field className="min-w-0">
                                <FieldLabel htmlFor="mcp-organization">Organization</FieldLabel>
                                <select
                                    id="mcp-organization"
                                    className="h-8 w-full min-w-0 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"
                                    value={organization}
                                    onChange={(event) => {
                                        setOrganization(event.target.value);
                                        setSelected([]);
                                    }}
                                >
                                    <option value="">Select an organization</option>
                                    {Array.from(
                                        new Map(
                                            consent.solutions.map((solution) => [
                                                solution.organization_id,
                                                solution.organization_name
                                            ])
                                        )
                                    ).map(([id, name]) => (
                                        <option key={id} value={id}>
                                            {name}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                            {organization ? (
                                <fieldset className="flex flex-col gap-2">
                                    <legend className="mb-2 text-sm font-medium">Solutions</legend>
                                    {consent.solutions
                                        .filter((solution) => solution.organization_id === organization)
                                        .map((solution) => (
                                            <label key={solution.id} className="flex items-start gap-2 text-sm">
                                                <input
                                                    type="checkbox"
                                                    className="mt-1 shrink-0"
                                                    checked={selected.includes(solution.id)}
                                                    disabled={selected.length >= 100 && !selected.includes(solution.id)}
                                                    onChange={(event) =>
                                                        setSelected((current) =>
                                                            event.target.checked
                                                                ? [...current, solution.id]
                                                                : current.filter((id) => id !== solution.id)
                                                        )
                                                    }
                                                />
                                                {solution.name}
                                            </label>
                                        ))}
                                </fieldset>
                            ) : null}
                            {consent.solutions.length === 0 ? (
                                <Text as="p" size="sm">
                                    No Solutions are available with your current permissions.
                                </Text>
                            ) : null}
                            <Stack gap={2}>
                                <Button
                                    variant="primary"
                                    className="w-full"
                                    type="submit"
                                    name="decision"
                                    value="allow"
                                    disabled={selected.length === 0}
                                >
                                    Allow access
                                </Button>
                                <Button
                                    variant="secondary"
                                    className="w-full"
                                    type="submit"
                                    name="decision"
                                    value="deny"
                                >
                                    Deny
                                </Button>
                            </Stack>
                        </Stack>
                    </fieldset>
                    <FieldError>
                        {decision.isError ? 'Could not submit the decision. Please try again.' : null}
                    </FieldError>
                </form>
            ) : null}
        </AuthLayout>
    );
}
