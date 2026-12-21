import { z } from 'zod';
import { api, ApiError } from '@/lib/api';
import { useNavigate } from 'react-router';
import { Link } from '@/components/ui/link';
import { passwordSchema } from './validation';
import { useSubmit } from '@/lib/hooks/use-submit';
import { zodResolver } from '@hookform/resolvers/zod';
import { AuthLayout, authButton } from './auth-layout';
import { useQueryClient } from '@tanstack/react-query';
import { clearSessionQueries } from '@/lib/react-query';
import { useForm, FormProvider } from 'react-hook-form';
import { useCurrentUser } from '@/platform/hooks/use-user';
import { useVerification } from '@/lib/hooks/use-verification';
import { zEmailPayload } from '@/lib/generated/platform-api-v1/zod.gen';
import { Field, Form, Text, Input, Stack, Button, Separator } from '@xlonglink/core/ui';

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
                <Link href="/auth/register" {...authButton}>
                    Request a new registration link
                </Link>
            ) : (
                <Button {...authButton} disabled aria-busy="true">
                    Verifying your email...
                </Button>
            )}
        </AuthLayout>
    );
}

function useRegistration(onExpired: () => void) {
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
        } catch (error: unknown) {
            if (!(error instanceof ApiError) || ![400, 409].includes(error.status)) throw error;

            if (error.status === 409) form.setError('root.accountConflict', { type: 'conflict' });

            // Expired setup cookies require recovering or replacing the registration link.
            if (error.status === 400) onExpired();

            return;
        }

        // Refresh the persistent identity observer after replacing the previous session.
        await clearSessionQueries(queryClient);
        await refetch();
        void navigate('/user/organizations', { replace: true });
    }
    const save = useSubmit(handleComplete, (cause) => form.setError('root', { message: cause.message }));
    return { form, save };
}

function RegistrationForm({ email, onExpired }: { email: string; onExpired: () => void }) {
    const { form, save } = useRegistration(onExpired);
    if (form.formState.errors.root?.accountConflict) {
        return (
            <AuthLayout title="Complete your account" description="Request a new registration link to continue.">
                <title>Verify Your Email | LongLink</title>
                <Link href={`/auth/register?${new URLSearchParams({ email })}`} {...authButton}>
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
                <FormProvider {...form}>
                    <Form
                        noValidate
                        onSubmit={(event) => {
                            void form.handleSubmit(save)(event);
                        }}
                        aria-busy={form.formState.isSubmitting}
                    >
                        <Stack gap={2}>
                            <Field name="name" required label="Name">
                                <Input aria-required="true" autoComplete="name" />
                            </Field>
                            <Field name="password" required label="Password">
                                <Input aria-required="true" autoComplete="new-password" type="password" />
                            </Field>
                            <Button {...authButton} type="submit">
                                Create account
                            </Button>
                        </Stack>
                    </Form>
                </FormProvider>
                <Separator />
                <Text as="p" size="xs" align="center" tone="muted">
                    By continuing, you agree to our <br />
                    <Link href="/terms/">Terms of Service</Link> and <Link href="/privacy/">Privacy Policy</Link>.
                </Text>
            </Stack>
        </AuthLayout>
    );
}
