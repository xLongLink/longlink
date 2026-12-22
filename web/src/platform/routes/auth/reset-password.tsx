import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Field, Input, Link, Stack, Text } from '@xlonglink/core/ui';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { api, ApiError } from '@/lib/api';
import { useSubmit } from '@/lib/hooks/use-submit';
import { useVerification } from '@/lib/hooks/use-verification';
import { PlatformForm } from '@/platform/components/platform-form';

import { AuthLayout, PasswordConfirmation } from './auth-layout';
import { passwordSchema } from './validation';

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

    let body: ReactNode = (
        <Button disabled aria-busy="true">
            Reset password
        </Button>
    );
    if (verification?.status === 'verified') body = <ResetPasswordForm />;
    else if (verification?.status === 'error') body = <ExpiredResetLink />;

    return (
        <AuthLayout title={null}>
            <title>Reset Password | LongLink</title>
            {body}
        </AuthLayout>
    );
}

function ExpiredResetLink() {
    return (
        <Stack gap={4}>
            <Text as="p" size="sm" tone="muted" align="center">
                This password reset link is invalid or expired. Request a new link to continue.
            </Text>
            <Link href="/auth/forgot-password" variant="primary">
                Request another reset link
            </Link>
        </Stack>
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
    if (form.formState.errors.root?.credential) return <ExpiredResetLink />;
    if (form.formState.isSubmitSuccessful) {
        return <PasswordConfirmation>Your password has been reset. You can now sign in.</PasswordConfirmation>;
    }

    return (
        <PlatformForm form={form} onSubmit={form.handleSubmit(save)}>
            <Stack gap={4}>
                <Field name="password" required label="New password">
                    <Input autoComplete="new-password" aria-required="true" type="password" />
                </Field>
                <Button type="submit">Reset password</Button>
            </Stack>
        </PlatformForm>
    );
}
