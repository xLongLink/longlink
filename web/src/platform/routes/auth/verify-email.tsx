import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Field, Form, Input, Link, Separator, Stack, Text } from '@xlonglink/core/ui';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { z } from 'zod';

import { api, ApiError } from '@/lib/api';
import { zEmailPayload } from '@/lib/generated/platform-api-v1/zod.gen';
import { useFormSubmit } from '@/lib/hooks/use-submit';
import { useVerification } from '@/lib/hooks/use-verification';
import { clearSessionQueries } from '@/lib/react-query';
import { useCurrentUser } from '@/platform/hooks/use-user';
import { AuthLayout } from '@/platform/routes/auth/auth-layout';
import { emailSearch, passwordSchema } from '@/platform/routes/auth/validation';

const REGISTRATION_TOKEN_KEY = 'longlink.registration.token';

const registrationCompleteSchema = z.object({
    name: z.string().trim().min(1, 'Name is required').max(255, 'Name cannot exceed 255 characters'),
    password: passwordSchema
});

/** Verifies an emailed registration link before collecting account credentials. */
export default function VerifyEmail() {
    const { verification, startVerification } = useVerification(REGISTRATION_TOKEN_KEY, async ({ signal, token }) => {
        const request = token
            ? api.post('/api/v1/auth/verify', { json: { token }, signal })
            : api('/api/v1/auth/register/setup', { signal });
        return await request.json(zEmailPayload);
    });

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
                <Link href="/auth/register" variant="primary">
                    Request a new registration link
                </Link>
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
    const form = useForm({
        defaultValues: { name: '', password: '' },
        resolver: zodResolver(registrationCompleteSchema)
    });

    const submit = useFormSubmit(form, async (json) => {
        try {
            await api.post('/api/v1/auth/register/complete', { json });
        } catch (error) {
            if (error instanceof ApiError) {
                if (error.status === 400) return onExpired();
                if (error.status === 409) return form.setError('root.accountConflict', { type: 'conflict' });
            }
            throw error;
        }

        // Refresh the persistent identity observer after replacing the previous session.
        await clearSessionQueries(queryClient);
        await refetch();
        void navigate('/editor/', { replace: true });
    });

    if (form.formState.errors.root?.accountConflict) {
        return (
            <AuthLayout title="Complete your account" description="Request a new registration link to continue.">
                <title>Verify Your Email | LongLink</title>
                <Link href={`/auth/register${emailSearch(email)}`} variant="primary">
                    Request a new registration link
                </Link>
            </AuthLayout>
        );
    }
    return (
        <AuthLayout>
            <title>Verify Your Email | LongLink</title>
            <Stack gap={3}>
                <Separator />
                <Form form={form} noValidate onSubmit={submit}>
                    <Stack gap={2}>
                        <Field name="name" required label="Name">
                            <Input aria-required="true" autoComplete="name" />
                        </Field>
                        <Field name="password" required label="Password">
                            <Input aria-required="true" autoComplete="new-password" type="password" />
                        </Field>
                        <Button type="submit">Create account</Button>
                    </Stack>
                </Form>
                <Separator />
                <Text as="p" size="xs" align="center" tone="muted">
                    By continuing, you agree to our <br />
                    <Link href="/terms/">Terms of Service</Link> and <Link href="/privacy/">Privacy Policy</Link>.
                </Text>
            </Stack>
        </AuthLayout>
    );
}
