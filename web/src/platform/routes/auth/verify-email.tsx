import { z } from 'zod';
import { TextField } from './field';
import type { ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { useForm } from 'react-hook-form';
import { AuthLayout } from './auth-layout';
import { useNavigate } from 'react-router';
import { passwordSchema } from './validation';
import { useSubmit } from '@/lib/hooks/use-submit';
import { Button } from '@/components/shadcn/button';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { clearSessionQueries } from '@/lib/react-query';
import { Link } from '@/components/longlink/action/link';
import { Text } from '@/components/longlink/display/text';
import { Separator } from '@/components/shadcn/separator';
import { Stack } from '@/components/longlink/layout/stack';
import { useCurrentUser } from '@/platform/hooks/use-user';
import { useVerification } from '@/lib/hooks/use-verification';
import { zEmailPayload } from '@/lib/generated/platform-api-v1/zod.gen';

const REGISTRATION_TOKEN_KEY = 'longlink.registration.token';

const registrationCompleteSchema = z.object({
    name: z.string().trim().min(1, 'Name is required').max(255, 'Name cannot exceed 255 characters'),
    password: passwordSchema
});

type RegistrationCompleteValues = z.infer<typeof registrationCompleteSchema>;

/** Verifies an emailed registration link before collecting account credentials. */
export default function VerifyEmail() {
    const { verification, startVerification } = useVerification(
        REGISTRATION_TOKEN_KEY,
        async ({ signal, token: registrationToken }) =>
            registrationToken
                ? await api('/api/v1/auth/verify', { json: { token: registrationToken }, method: 'POST', signal }).json(
                      zEmailPayload
                  )
                : await api('/api/v1/auth/register/setup', { signal }).json(zEmailPayload)
    );

    if (verification?.status === 'verified') {
        return (
            <RegistrationForm
                email={verification.data.email}
                onExpired={() => {
                    void startVerification('');
                }}
            />
        );
    }

    return (
        <AuthLayout
            title="Verify your email"
            description={
                verification?.status === 'error'
                    ? 'Request a new registration link to continue.'
                    : 'Verifying your email...'
            }
        >
            <title>Verify Your Email | LongLink</title>
            {verification?.status === 'error' ? (
                <Stack gap={3}>
                    <Link href="/auth/register" variant="primary">
                        Request a new registration link
                    </Link>
                </Stack>
            ) : (
                <Button disabled aria-busy="true">
                    Verifying your email...
                </Button>
            )}
        </AuthLayout>
    );
}

function RegistrationForm({ email, onExpired }: { email: string; onExpired: () => void }) {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { refetch } = useCurrentUser();
    const form = useForm<RegistrationCompleteValues>({
        defaultValues: { name: '', password: '' },
        resolver: zodResolver(registrationCompleteSchema)
    });

    /** Creates the account and clears the previous session's cached data. */
    async function handleComplete(payload: RegistrationCompleteValues) {
        // Recover only expected account-creation transport failures.
        try {
            await api('/api/v1/auth/register/complete', { json: payload, method: 'POST' });
        } catch (cause: unknown) {
            if (!(cause instanceof ApiError) || ![400, 409].includes(cause.status)) throw cause;

            if (cause.status === 409) form.setError('root.accountConflict', { type: 'conflict' });

            // Expired setup cookies require recovering or replacing the registration link.
            if (cause.status === 400) onExpired();

            return;
        }

        // Refresh the persistent identity observer after replacing the previous session.
        await clearSessionQueries(queryClient);
        await refetch();
        void navigate('/user/organizations', { replace: true });
    }
    const save = useSubmit(handleComplete, { onError: (error) => form.setError('root', { message: error.message }) });

    const recoveryRegisterHref = `/auth/register?${new URLSearchParams({ email })}`;

    let title: ReactNode;
    let description: string | null = 'Request a new registration link to continue.';
    let headingSize: 3 | undefined;
    let body: ReactNode;

    if (form.formState.errors.root?.accountConflict) {
        // Account races cannot succeed by resubmitting the same form.
        title = 'Complete your account';
        body = (
            <Link href={recoveryRegisterHref} variant="primary">
                Request a new registration link
            </Link>
        );
    } else {
        title = <span className="block text-nowrap">Welcome to LongLink</span>;
        description = null;
        headingSize = 3;
        body = (
            <Stack gap={3}>
                <Separator />
                <form noValidate onSubmit={form.handleSubmit(save)} aria-busy={form.formState.isSubmitting}>
                    <Stack gap={2}>
                        <TextField
                            {...form.register('name')}
                            error={form.formState.errors.name?.message}
                            autoComplete="name"
                            required
                            label="Name"
                        />
                        <TextField
                            {...form.register('password')}
                            error={form.formState.errors.password?.message}
                            autoComplete="new-password"
                            required
                            label="Password"
                            type="password"
                        />
                        <Button className="w-full" type="submit">
                            Create account
                        </Button>
                    </Stack>
                </form>
                <Separator />
                <Text as="p" size="xs" align="center" tone="muted">
                    By continuing, you agree to our <br />
                    <Link href="/terms/">Terms of Service</Link> and <Link href="/privacy/">Privacy Policy</Link>.
                </Text>
            </Stack>
        );
    }

    return (
        <AuthLayout title={title} description={description} headingSize={headingSize}>
            <title>Verify Your Email | LongLink</title>
            {body}
        </AuthLayout>
    );
}
