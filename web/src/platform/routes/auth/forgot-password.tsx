import { api } from '@/lib/api';
import { Link } from '@/components/ui/link';
import { useSubmit } from '@/lib/hooks/use-submit';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, FormProvider } from 'react-hook-form';
import { emailPayloadSchema, type EmailPayload } from './validation';
import { AuthLayout, authButton, PasswordConfirmation } from './auth-layout';
import { Field, Form, Icon, Text, Input, Stack, Button } from '@xlonglink/core/ui';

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
                <FormProvider {...form}>
                    <Text align="center">
                        <Link href="/login">Back to sign in</Link>
                    </Text>
                    <Form
                        noValidate
                        onSubmit={(event) => {
                            void form.handleSubmit(save)(event);
                        }}
                        aria-busy={form.formState.isSubmitting}
                    >
                        <Stack gap={4}>
                            <Field name="email" required label="Email">
                                <Input aria-required="true" autoComplete="email" type="email" />
                            </Field>
                            <Button {...authButton} type="submit">
                                <Icon icon="mail" size="sm" />
                                Send reset email
                            </Button>
                        </Stack>
                    </Form>
                </FormProvider>
            )}
            <Text size="sm" align="center">
                <Link href="mailto:info@longlink.dev">Contact support</Link>
            </Text>
        </AuthLayout>
    );
}
