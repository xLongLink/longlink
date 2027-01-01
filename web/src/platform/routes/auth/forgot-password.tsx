import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Field, Form, Icon, Input, Link, Stack, Text } from '@xlonglink/core/ui';
import { useForm } from 'react-hook-form';

import { api } from '@/lib/api';
import { useFormSubmit } from '@/lib/hooks/use-submit';
import { AuthLayout, PasswordConfirmation } from '@/platform/routes/auth/auth-layout';
import { emailPayloadSchema } from '@/platform/routes/auth/validation';

/** Requests a password reset email without disclosing whether an account exists. */
export default function ForgotPassword() {
    const form = useForm({ defaultValues: { email: '' }, resolver: zodResolver(emailPayloadSchema) });
    const submit = useFormSubmit(form, async (json) => {
        await api.post('/api/v1/auth/forgot-password', { json });
    });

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
                    <Form form={form} noValidate onSubmit={submit}>
                        <Stack gap={4}>
                            <Field name="email" required label="Email">
                                <Input aria-required="true" autoComplete="email" type="email" />
                            </Field>
                            <Button type="submit">
                                <Icon icon="mail" size="sm" />
                                Send reset email
                            </Button>
                        </Stack>
                    </Form>
                </>
            )}
            <Text size="sm" align="center">
                <Link href="mailto:info@longlink.dev">Contact support</Link>
            </Text>
        </AuthLayout>
    );
}
