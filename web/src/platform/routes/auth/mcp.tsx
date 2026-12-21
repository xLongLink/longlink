import { api } from '@/lib/api';
import { useState } from 'react';
import { useSubmit } from '@/lib/hooks/use-submit';
import { AuthLayout, authButton } from './auth-layout';
import { Navigate, useSearchParams } from 'react-router';
import { useCurrentUser } from '@/platform/hooks/use-user';
import { useMutation, useQuery } from '@tanstack/react-query';
import { zConsent, zAuthorizationRedirect } from '@/lib/generated/platform-api-v1/zod.gen';
import { Field, Form, Text, Stack, Button, Select, Checkbox, Separator } from '@xlonglink/core/ui';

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
        queryFn: async ({ signal }) => await api(`/api/v1/mcp/consent?${query}`, { signal }).json(zConsent),
        enabled: Boolean(user),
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
    const submit = useSubmit(decision.mutateAsync);

    // Preserve only this first-party approval route across password or provider login.
    if (loadingUser) return <title>Authorize MCP | LongLink</title>;

    if (!user) {
        return <Navigate replace to={`/login?${new URLSearchParams({ return_to: `/mcp/authorize?${query}` })}`} />;
    }

    const organizations = new Map(
        consent?.solutions.map((solution) => [solution.organization_id, solution.organization_name])
    );

    return (
        <AuthLayout title="Authorize MCP access">
            <title>Authorize MCP | LongLink</title>
            <Separator />
            {isLoading ? <Text as="p">Loading authorization request…</Text> : null}
            {error ? <Text as="p">This authorization request is invalid.</Text> : null}
            {consent ? (
                <Form
                    onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget, event.nativeEvent.submitter);
                        void submit(data);
                    }}
                    aria-busy={decision.isPending}
                >
                    <fieldset disabled={decision.isPending} className="contents wrap-anywhere">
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
                                            {Math.round(consent.expires_in / 86_400)} days.
                                        </Text>
                                        <p className="break-all">{consent.redirect_uri}</p>
                                        <Text as="p" size="xs" tone="muted">
                                            Client names are self-reported. Approve only if you recognize this callback.
                                        </Text>
                                    </Stack>
                                </details>
                            </Stack>
                            <Field id="mcp-organization" label="Organization">
                                <Select
                                    disabled={decision.isPending}
                                    options={[
                                        { value: '', label: 'Select an organization' },
                                        ...Array.from(organizations, ([value, label]) => ({ value, label }))
                                    ]}
                                    value={organization}
                                    onChange={(value) => {
                                        setOrganization(value ?? '');
                                        setSelected([]);
                                    }}
                                />
                            </Field>
                            {organization ? (
                                <fieldset className="flex flex-col gap-2">
                                    <legend className="mb-2 text-sm font-medium">Solutions</legend>
                                    {consent.solutions
                                        .filter((solution) => solution.organization_id === organization)
                                        .map((solution) => (
                                            <Field key={solution.id} label={solution.name}>
                                                <Checkbox
                                                    value={selected.includes(solution.id)}
                                                    disabled={
                                                        decision.isPending ||
                                                        (selected.length >= 100 && !selected.includes(solution.id))
                                                    }
                                                    onChange={(checked) =>
                                                        setSelected((current) =>
                                                            checked
                                                                ? [...current, solution.id]
                                                                : current.filter((id) => id !== solution.id)
                                                        )
                                                    }
                                                />
                                            </Field>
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
                                    {...authButton}
                                    type="submit"
                                    name="decision"
                                    value="allow"
                                    disabled={selected.length === 0}
                                >
                                    Allow access
                                </Button>
                                <Button {...authButton} type="submit" name="decision" value="deny">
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
            ) : null}
        </AuthLayout>
    );
}
