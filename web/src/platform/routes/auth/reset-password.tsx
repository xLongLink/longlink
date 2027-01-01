import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Field, Form, Input, Link, Stack, Text } from '@xlonglink/core/ui';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { api, ApiError } from '@/lib/api';
import { useFormSubmit } from '@/lib/hooks/use-submit';
import { useVerification } from '@/lib/hooks/use-verification';
import { AuthLayout, PasswordConfirmation } from '@/platform/routes/auth/auth-layout';
import { passwordSchema } from '@/platform/routes/auth/validation';

const PASSWORD_RESET_TOKEN_KEY = 'longlink.password-reset.token';

const resetPasswordSchema = z.object({ password: passwordSchema });

/** Accepts a password reset token and saves a new password. */
export default function ResetPassword() {
    const { verification } = useVerification(PASSWORD_RESET_TOKEN_KEY, async ({ signal, token }) => {
        await (token
            ? api.post('/api/v1/auth/reset-password/verify', { json: { token }, signal })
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

function ResetPasswordForm() {
    const form = useForm({ defaultValues: { password: '' }, resolver: zodResolver(resetPasswordSchema) });
    const submit = useFormSubmit(form, async (json) => {
        try {
            await api.post('/api/v1/auth/reset-password', { json });
        } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 400) throw error;
            form.setError('root.credential', { type: 'expired' });
        }
    });

    if (form.formState.errors.root?.credential) return <ExpiredResetLink />;
    if (form.formState.isSubmitSuccessful) {
        return <PasswordConfirmation>Your password has been reset. You can now sign in.</PasswordConfirmation>;
    }

    return (
        <Form form={form} noValidate onSubmit={submit}>
            <Stack gap={4}>
                <Field name="password" required label="New password">
                    <Input autoComplete="new-password" aria-required="true" type="password" />
                </Field>
                <Button type="submit">Reset password</Button>
            </Stack>
        </Form>
    );
}
