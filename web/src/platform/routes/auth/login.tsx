import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Field, Form, Icon, Input, Item, Link, Separator, Stack, Text } from '@xlonglink/core/ui';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Navigate, useSearchParams } from 'react-router';

import { GitHubIcon } from '@/components/svg/github';
import { GoogleIcon } from '@/components/svg/google';
import { api, ApiError, apiOrigin } from '@/lib/api';
import { useApiError } from '@/lib/errors';
import { zOAuthAvailability } from '@/lib/generated/platform-api-v1/zod.gen';
import { useFormSubmit } from '@/lib/hooks/use-submit';
import { clearSessionQueries } from '@/lib/react-query';
import { useCurrentUser } from '@/platform/hooks/use-user';
import { AuthLayout } from '@/platform/routes/auth/auth-layout';
import { emailPayloadSchema, emailSearch, passwordSchema } from '@/platform/routes/auth/validation';

const loginSchema = emailPayloadSchema.extend({ password: passwordSchema });

const oauthProviders = [
    { availability: 'google', label: 'Continue with Google', path: '/api/v1/auth/oauth/google', icon: GoogleIcon },
    { availability: 'github', label: 'Continue with GitHub', path: '/api/v1/auth/oauth/github', icon: GitHubIcon }
] as const;

function PasswordField() {
    const [isPasswordVisible, setIsPasswordVisible] = useState(false);
    return (
        <Stack gap={1}>
            <Stack direction="horizontal" gap={0} align="center" justify="between" wrap="wrap">
                <label htmlFor="login-password">
                    <Text size="sm" weight="medium">
                        Password
                    </Text>
                </label>
                <Link href="/auth/forgot-password">Forgot password?</Link>
            </Stack>
            <Stack direction="horizontal" gap={1} align="start">
                <Field id="login-password" name="password" required>
                    <Input
                        autoComplete="current-password"
                        aria-required="true"
                        type={isPasswordVisible ? 'text' : 'password'}
                    />
                </Field>
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label={isPasswordVisible ? 'Hide password' : 'Show password'}
                    onClick={() => setIsPasswordVisible((visible) => !visible)}
                    title={isPasswordVisible ? 'Hide password' : 'Show password'}
                    type="button"
                >
                    <Icon icon={isPasswordVisible ? 'eye-off' : 'eye'} size="sm" />
                </Button>
            </Stack>
        </Stack>
    );
}

function useLoginParams() {
    const [searchParams] = useSearchParams();
    const reportApiError = useApiError();
    const oauthError = searchParams.get('oauth_error') === '1';
    const requestedReturn = searchParams.get('return_to');

    // Continue only to the first-party MCP approval route, never a client-supplied external URL.
    const destination = requestedReturn?.startsWith('/mcp/authorize?') === true ? requestedReturn : '/editor/';

    useEffect(() => {
        if (oauthError) {
            reportApiError(new ApiError('Unable to sign in with this provider. Please try again.', 400));
        }
    }, [oauthError, reportApiError]);

    return { destination, email: searchParams.get('email') ?? '' };
}

function ProviderLogin({ destination }: { destination: string }) {
    const { data } = useQuery({
        queryKey: ['public-api', '/api/v1/auth/oauth'],
        queryFn: async ({ signal }) => await api('/api/v1/auth/oauth', { signal }).json(zOAuthAvailability),
        staleTime: Infinity
    });
    const providers = oauthProviders.filter((provider) => data?.[provider.availability]);
    if (providers.length === 0) return null;
    return (
        <Stack gap={2}>
            <Stack direction="horizontal" align="center" gap={3}>
                <Item size="fill">
                    <Separator aria-hidden />
                </Item>
                <Text size="sm" tone="muted">
                    or
                </Text>
                <Item size="fill">
                    <Separator aria-hidden />
                </Item>
            </Stack>
            {providers.map((provider) => (
                <Button
                    key={provider.availability}
                    type="button"
                    onClick={() =>
                        window.location.assign(
                            `${apiOrigin ?? ''}${provider.path}?${new URLSearchParams({ return_to: destination })}`
                        )
                    }
                >
                    <provider.icon aria-hidden />
                    {provider.label}
                </Button>
            ))}
        </Stack>
    );
}

/** Renders the standalone account sign-in page. */
export default function Login() {
    const { destination, email } = useLoginParams();
    const queryClient = useQueryClient();
    const { data: user, refetch } = useCurrentUser();
    const form = useForm({ defaultValues: { email, password: '' }, resolver: zodResolver(loginSchema) });
    const currentEmail = useWatch({ control: form.control, name: 'email' });
    const submit = useFormSubmit(form, async (json) => {
        await api.post('/api/v1/auth/password/login', { json });
        await clearSessionQueries(queryClient);
        await refetch({ throwOnError: true });
    });

    if (user) {
        return (
            <>
                <title>LongLink</title>
                <Navigate replace to={destination} />
            </>
        );
    }

    return (
        <AuthLayout>
            <title>Sign In | LongLink</title>
            <Stack gap={4}>
                <Separator />
                <Stack gap={2}>
                    <Form form={form} noValidate onSubmit={submit}>
                        <Stack gap={2}>
                            <Field name="email" label="Email">
                                <Input autoComplete="username" type="email" />
                            </Field>
                            <PasswordField />
                            <Button type="submit">
                                <Icon icon="log-in" size="sm" />
                                Sign In
                            </Button>
                        </Stack>
                    </Form>
                    <ProviderLogin destination={destination} />
                </Stack>

                <Text size="sm" align="center" tone="muted">
                    New to LongLink? <Link href={`/auth/register${emailSearch(currentEmail)}`}>Create account</Link>
                </Text>
            </Stack>
        </AuthLayout>
    );
}
