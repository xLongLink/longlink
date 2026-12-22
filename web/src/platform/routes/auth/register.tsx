import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Field, Form, Icon, Input, Link, Separator, Stack, Text } from '@xlonglink/core/ui';
import { useForm, useWatch } from 'react-hook-form';
import { useSearchParams } from 'react-router';

import { api } from '@/lib/api';
import { useSubmit } from '@/lib/hooks/use-submit';
import { useNotification } from '@/lib/notifications';

import { AuthLayout } from './auth-layout';
import { type EmailPayload, emailPayloadSchema } from './validation';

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
        (cause) => form.setError('root', { message: cause.message })
    );

    return (
        <AuthLayout>
            <title>Create Account | LongLink</title>
            <Stack gap={3}>
                <Separator />
                <Form form={form} noValidate onSubmit={form.handleSubmit(save)}>
                    <Stack gap={3}>
                        <Field name="email" required label="Email">
                            <Input aria-required="true" autoComplete="email" type="email" />
                        </Field>
                        <Button type="submit">
                            <Icon icon="mail" size="sm" />
                            Send registration link
                        </Button>
                    </Stack>
                </Form>
                <Text size="sm" tone="muted" align="center">
                    Already have an account? <Link href={`/login${signInSearch}`}>Sign In</Link>
                </Text>
            </Stack>
        </AuthLayout>
    );
}
