import { api } from '@/lib/api';
import { AuthLayout } from './auth-layout';
import { Link } from '@/components/ui/link';
import { useSearchParams } from 'react-router';
import { useSubmit } from '@/lib/hooks/use-submit';
import { useNotification } from '@/lib/notifications';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch, FormProvider } from 'react-hook-form';
import { emailPayloadSchema, type EmailPayload } from './validation';
import { Form, Icon, Text, Input, Stack, Button, Separator } from '@xlonglink/core';

/** Starts stateless account registration with an email verification link. */
export default function Register() {
    const showNotification = useNotification();
    const [searchParams] = useSearchParams();

    const form = useForm<EmailPayload>({
        defaultValues: { email: searchParams.get('email') ?? '' },
        resolver: zodResolver(emailPayloadSchema)
    });

    const trimmedEmail = useWatch({ control: form.control, name: 'email' }).trim();
    const signInSearch = trimmedEmail ? `?${new URLSearchParams({ email: trimmedEmail })}` : '';
    const save = useSubmit(
        async (payload: EmailPayload) => {
            await api('/api/v1/auth/register', { json: payload, method: 'POST' });
            showNotification('Check your inbox for the registration link.');
        },
        (error) => form.setError('root', { message: error.message })
    );

    return (
        <AuthLayout>
            <title>Create Account | LongLink</title>
            <Stack gap={3}>
                <Separator />
                <FormProvider {...form}>
                    <Form noValidate onSubmit={form.handleSubmit(save)} aria-busy={form.formState.isSubmitting}>
                        <Stack gap={3}>
                            <Input
                                name="email"
                                aria-required="true"
                                autoComplete="email"
                                required
                                label="Email"
                                type="email"
                            />
                            <Button type="submit">
                                <Icon icon="mail" size="sm" />
                                Send registration link
                            </Button>
                        </Stack>
                    </Form>
                </FormProvider>
                <Text size="sm" tone="muted" align="center">
                    Already have an account? <Link href={`/login${signInSearch}`}>Sign In</Link>
                </Text>
            </Stack>
        </AuthLayout>
    );
}
