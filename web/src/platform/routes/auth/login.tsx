import { z } from 'zod';
import { api, ApiError } from '@/lib/api';
import { useApiError } from '@/lib/errors';
import { Link } from '@/components/ui/link';
import { useEffect, useState } from 'react';
import { useSubmit } from '@/lib/hooks/use-submit';
import { GitHubIcon } from '@/components/svg/github';
import { GoogleIcon } from '@/components/svg/google';
import { zodResolver } from '@hookform/resolvers/zod';
import { AuthLayout, authButton } from './auth-layout';
import { clearSessionQueries } from '@/lib/react-query';
import { Navigate, useSearchParams } from 'react-router';
import { emailSchema, passwordSchema } from './validation';
import { useCurrentUser } from '@/platform/hooks/use-user';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch, FormProvider } from 'react-hook-form';
import { zOAuthAvailability } from '@/lib/generated/platform-api-v1/zod.gen';
import { Field, Form, Icon, Item, Text, Input, Stack, Button, Separator } from '@xlonglink/core/ui';

const loginSchema = z.object({ email: emailSchema, password: passwordSchema });

type LoginValues = z.infer<typeof loginSchema>;

const oauthProviders = [
    { availability: 'google', label: 'Continue with Google', path: '/api/v1/auth/oauth/google', icon: GoogleIcon },
    { availability: 'github', label: 'Continue with GitHub', path: '/api/v1/auth/oauth/github', icon: GitHubIcon }
] as const;

/** Renders the standalone account sign-in page. */
export default function Login() {
    const [isPasswordVisible, setIsPasswordVisible] = useState(false);
    const [searchParams] = useSearchParams();
    const queryClient = useQueryClient();
    const reportApiError = useApiError();
    const oauthError = searchParams.get('oauth_error') === '1';
    const requestedReturn = searchParams.get('return_to');

    // Continue only to the first-party MCP approval route, never a client-supplied external URL.
    const destination =
        requestedReturn?.startsWith('/mcp/authorize?') === true ? requestedReturn : '/user/organizations';
    const { data: user, refetch } = useCurrentUser();

    const { data: oauthAvailability } = useQuery({
        queryKey: ['public-api', '/api/v1/auth/oauth'],
        queryFn: async ({ signal }) => await api('/api/v1/auth/oauth', { signal }).json(zOAuthAvailability),
        enabled: !user,
        staleTime: Infinity
    });

    // Resolve enabled providers once for both section visibility and button rendering.
    const availableOAuthProviders = oauthProviders.filter(
        (provider) => oauthAvailability?.[provider.availability] === true
    );

    const form = useForm<LoginValues>({
        defaultValues: { email: searchParams.get('email') ?? '', password: '' },
        resolver: zodResolver(loginSchema)
    });

    const trimmedEmail = useWatch({ control: form.control, name: 'email' }).trim();
    const registerSearch = trimmedEmail ? `?${new URLSearchParams({ email: trimmedEmail })}` : '';

    useEffect(() => {
        if (oauthError) {
            reportApiError(new ApiError('Unable to sign in with this provider. Please try again.', 400));
        }
    }, [oauthError, reportApiError]);

    const save = useSubmit(
        async (payload: LoginValues) => {
            await api('/api/v1/auth/password/login', { json: payload, method: 'POST' });
            await clearSessionQueries(queryClient);
            await refetch({ throwOnError: true });
        },
        (cause) => form.setError('root', { message: cause.message })
    );

    // Keep authenticated users out of the sign-in page.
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
                    <FormProvider {...form}>
                        <Form
                            noValidate
                            onSubmit={(event) => {
                                void form.handleSubmit(save)(event);
                            }}
                            aria-busy={form.formState.isSubmitting}
                        >
                            <Stack gap={2}>
                                <Field name="email" label="Email">
                                    <Input autoComplete="username" type="email" />
                                </Field>
                                <Stack gap={1}>
                                    <Stack direction="horizontal" gap={0} align="center" justify="between">
                                        <label htmlFor="login-password">
                                            <Text size="sm" weight="medium">
                                                Password
                                            </Text>
                                        </label>
                                        <Link href="/auth/forgot-password" tone="muted">
                                            Forgot password?
                                        </Link>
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
                                <Button {...authButton} type="submit">
                                    <Icon icon="log-in" size="sm" />
                                    Sign In
                                </Button>
                            </Stack>
                        </Form>
                    </FormProvider>
                    {availableOAuthProviders.length > 0 ? (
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
                            {availableOAuthProviders.map((provider) => (
                                <Button
                                    key={provider.availability}
                                    {...authButton}
                                    type="button"
                                    onClick={() =>
                                        window.location.assign(
                                            `${provider.path}?${new URLSearchParams({ return_to: destination })}`
                                        )
                                    }
                                >
                                    <provider.icon aria-hidden />
                                    {provider.label}
                                </Button>
                            ))}
                        </Stack>
                    ) : null}
                </Stack>

                <Text size="sm" align="center" tone="muted">
                    New to LongLink? <Link href={`/auth/register${registerSearch}`}>Create account</Link>
                </Text>
            </Stack>
        </AuthLayout>
    );
}
