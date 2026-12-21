import { z } from 'zod';
import type { ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { Link } from '@/components/ui/link';
import { passwordSchema } from './validation';
import { useSubmit } from '@/lib/hooks/use-submit';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, FormProvider } from 'react-hook-form';
import { useVerification } from '@/lib/hooks/use-verification';
import { AuthLayout, PasswordConfirmation } from './auth-layout';
import { Field, Form, Input, Stack, Button, Separator } from '@xlonglink/core/ui';

const PASSWORD_RESET_TOKEN_KEY = 'longlink.password-reset.token';

const resetPasswordSchema = z.object({ password: passwordSchema });

type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

/** Returns whether an API error reports an invalid or expired reset token. */
function isBadTokenError(cause: unknown): boolean {
    return cause instanceof ApiError && cause.status === 400;
}

/** Accepts a password reset token and saves a new password. */
export default function ResetPassword() {
    const { verification } = useVerification(PASSWORD_RESET_TOKEN_KEY, async ({ signal, token: resetToken }) => {
        await (resetToken
            ? api('/api/v1/auth/reset-password/verify', { json: { token: resetToken }, method: 'POST', signal })
            : api('/api/v1/auth/reset-password/setup', { signal }));
    });

    if (verification?.status === 'verified') return <ResetPasswordForm />;

    return (
        <AuthLayout
            title="Set a new password"
            description={
                verification?.status === 'error'
                    ? 'This password reset link is invalid or expired. Request a new link to continue.'
                    : 'Choose a new password for your LongLink account.'
            }
        >
            <title>Set a New Password | LongLink</title>
            <Separator />
            {verification?.status === 'error' ? (
                <Link href="/auth/forgot-password" variant="primary">
                    Request another reset link
                </Link>
            ) : (
                <Button disabled aria-busy="true">
                    Reset password
                </Button>
            )}
        </AuthLayout>
    );
}

function usePasswordReset() {
    const form = useForm<ResetPasswordValues>({
        defaultValues: { password: '' },
        resolver: zodResolver(resetPasswordSchema)
    });

    const save = useSubmit(
        async (payload: ResetPasswordValues) => {
            try {
                await api('/api/v1/auth/reset-password', { json: payload, method: 'POST' });
            } catch (error: unknown) {
                if (!isBadTokenError(error)) throw error;
                form.setError('root.credential', { type: 'expired' });
            }
        },
        (cause) => form.setError('root', { message: cause.message })
    );
    return { form, save };
}

function ResetPasswordForm() {
    const { form, save } = usePasswordReset();
    let description = 'Choose a new password for your LongLink account.';
    let body: ReactNode = (
        <PasswordConfirmation>Your password has been reset. You can now sign in.</PasswordConfirmation>
    );

    // Invalid and expired credentials require a replacement email.
    if (form.formState.errors.root?.credential) {
        description = 'This password reset link is invalid or expired. Request a new link to continue.';
        body = (
            <Link href="/auth/forgot-password" variant="primary">
                Request another reset link
            </Link>
        );
    } else if (!form.formState.isSubmitSuccessful) {
        body = (
            <FormProvider {...form}>
                <Form
                    noValidate
                    onSubmit={(event) => {
                        void form.handleSubmit(save)(event);
                    }}
                    aria-busy={form.formState.isSubmitting}
                >
                    <Stack gap={4}>
                        <Field name="password" required label="New password">
                            <Input autoComplete="new-password" aria-required="true" type="password" />
                        </Field>
                        <Button type="submit">Reset password</Button>
                    </Stack>
                </Form>
            </FormProvider>
        );
    }

    return (
        <AuthLayout title="Set a new password" description={description}>
            <title>Set a New Password | LongLink</title>
            <Separator />
            {body}
        </AuthLayout>
    );
}
