import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Field, Icon, Input, Link, Stack, Text } from '@xlonglink/core/ui';
import { useForm } from 'react-hook-form';

import { api } from '@/lib/api';
import { useSubmit } from '@/lib/hooks/use-submit';
import { PlatformForm } from '@/platform/components/platform-form';

import { AuthLayout, PasswordConfirmation } from './auth-layout';
import { type EmailPayload, emailPayloadSchema } from './validation';

/** Requests a password reset email without disclosing whether an account exists. */
export default function ForgotPassword() {
    const form = useForm<EmailPayload>({ defaultValues: { email: '' }, resolver: zodResolver(emailPayloadSchema) });
    const save = useSubmit(
        async (payload: EmailPayload) => {
            await api('/api/v1/auth/forgot-password', { json: payload, method: 'POST' });
        },
        (cause) => form.setError('root', { message: cause.message })
    );

    return (
        <AuthLayout title="Reset your password">
            <title>Reset Your Password | LongLink</title>
            {form.formState.isSubmitSuccessful ? (
                <PasswordConfirmation>
                    If an account exists for that email, password reset instructions are on the way.
                </PasswordConfirmation>
            ) : (
                <>
                    <Text align="center">
                        <Link href="/login">Back to sign in</Link>
                    </Text>
                    <PlatformForm form={form} onSubmit={form.handleSubmit(save)}>
                        <Stack gap={4}>
                            <Field name="email" required label="Email">
                                <Input aria-required="true" autoComplete="email" type="email" />
                            </Field>
                            <Button type="submit">
                                <Icon icon="mail" size="sm" />
                                Send reset email
                            </Button>
                        </Stack>
                    </PlatformForm>
                </>
            )}
            <Text size="sm" align="center">
                <Link href="mailto:info@longlink.dev">Contact support</Link>
            </Text>
        </AuthLayout>
    );
}
