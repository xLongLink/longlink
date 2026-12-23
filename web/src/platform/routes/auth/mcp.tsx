import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, CheckboxGroup, Field, Form, Select, Separator, Stack, Text } from '@xlonglink/core/ui';
import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';

import { api } from '@/lib/api';
import { zAuthorizationRedirect, zConsent } from '@/lib/generated/platform-api-v1/zod.gen';
import { useSubmit } from '@/lib/hooks/use-submit';
import { useCurrentUser } from '@/platform/hooks/use-user';

import { AuthLayout } from './auth-layout';

type Consent = ReturnType<typeof zConsent.parse>;

function ConnectionDetails({ consent }: { consent: Consent }) {
    return (
        <Stack gap={2}>
            <Text as="p">{consent.client_name} requests access to LongLink.</Text>
            <Text as="p" size="xs" tone="muted">
                Uses your current permissions. Expires after {Math.round(consent.expires_in / 86_400)} days.
            </Text>
            <Text as="p" size="xs" tone="muted">
                Client names are self-reported. Approve only if you recognize this callback.
            </Text>
            <Text as="p" size="xs" font="mono">
                {consent.redirect_uri}
            </Text>
        </Stack>
    );
}

function ConsentForm({ consent, params }: { consent: Consent; params: URLSearchParams }) {
    const [organization, setOrganization] = useState('');
    const [selected, setSelected] = useState<string[]>([]);
    const organizations = new Map<string, string>();
    const choices = new Map<string, string>();
    for (const solution of consent.solutions) {
        organizations.set(solution.organization_id, solution.organization_name);
        if (solution.organization_id === organization) choices.set(solution.id, solution.name);
    }
    const retained = selected.filter((id) => choices.has(id));
    if (retained.length !== selected.length) setSelected(retained);

    const decision = useMutation({
        networkMode: 'always',
        mutationFn: async (approve: boolean) => {
            const json = {
                ...Object.fromEntries(params),
                approve,
                organization_id: approve ? organization : null,
                solution_ids: approve ? selected : []
            };
            return await api.post('/api/v1/mcp/consent', { json }).json(zAuthorizationRedirect);
        }
    });
    const submit = useSubmit(async (approve: boolean) => {
        await decision.mutateAsync(approve, { onSuccess: ({ url }) => window.location.assign(url) });
    });

    return (
        <Form
            onSubmit={(event) => {
                event.preventDefault();
                const choice = new FormData(event.currentTarget, event.nativeEvent.submitter).get('decision');
                if (choice === 'deny') void submit(false);
                if (choice === 'allow' && selected.length > 0) void submit(true);
            }}
            aria-busy={decision.isPending}
        >
            <fieldset disabled={decision.isPending}>
                <Stack gap={4}>
                    <ConnectionDetails consent={consent} />
                    <Field id="mcp-organization" label="Organization">
                        <Select
                            disabled={decision.isPending}
                            options={[
                                { value: '', label: 'Select an organization' },
                                ...Array.from(organizations, ([value, label]) => ({ value, label }))
                            ]}
                            value={organization}
                            onChange={(value) => setOrganization(value ?? '')}
                        />
                    </Field>
                    {organization && (
                        <Field label="Solutions">
                            <CheckboxGroup
                                value={selected}
                                onChange={setSelected}
                                disabled={decision.isPending}
                                options={Array.from(choices, ([id, name]) => ({
                                    value: id,
                                    label: name,
                                    disabled: selected.length >= 100 && !selected.includes(id)
                                }))}
                            />
                        </Field>
                    )}
                    {consent.solutions.length === 0 ? (
                        <Text as="p" size="sm">
                            No Solutions are available with your current permissions.
                        </Text>
                    ) : null}
                    <Stack gap={2}>
                        <Button type="submit" name="decision" value="allow" disabled={selected.length === 0}>
                            Allow access
                        </Button>
                        <Button type="submit" name="decision" value="deny">
                            Deny
                        </Button>
                    </Stack>
                </Stack>
            </fieldset>
            {decision.isError && (
                <Text as="p" role="alert" size="sm" tone="destructive">
                    Could not submit the decision. Please try again.
                </Text>
            )}
        </Form>
    );
}

/** Reuses browser login before granting selected Solutions to an account-level connector. */
export default function McpAuthorization() {
    const [params] = useSearchParams();
    const { data: user, isLoading: loadingUser } = useCurrentUser();
    const query = params.toString();
    const { data: consent, status } = useQuery({
        queryKey: ['api', '/api/v1/mcp/consent', query, user?.id],
        queryFn: async ({ signal }) => await api(`/api/v1/mcp/consent?${query}`, { signal }).json(zConsent),
        enabled: Boolean(user),
        retry: false
    });

    // Preserve only this first-party approval route across password or provider login.
    if (loadingUser) return <title>Authorize MCP | LongLink</title>;

    if (!user) {
        return <Navigate replace to={`/login?${new URLSearchParams({ return_to: `/mcp/authorize?${query}` })}`} />;
    }

    return (
        <AuthLayout title="Authorize MCP access">
            <title>Authorize MCP | LongLink</title>
            <Separator />
            {status === 'pending' && <Text as="p">Loading authorization request…</Text>}
            {status === 'error' && <Text as="p">This authorization request is invalid.</Text>}
            {status === 'success' && <ConsentForm key={`${user.id}:${query}`} consent={consent} params={params} />}
        </AuthLayout>
    );
}
