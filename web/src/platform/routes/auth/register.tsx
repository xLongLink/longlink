import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Field, Form, Icon, Input, Link, Separator, Stack, Text } from '@xlonglink/core/ui';
import { useForm, useWatch } from 'react-hook-form';
import { useSearchParams } from 'react-router';

import { api } from '@/lib/api';
import { useFormSubmit } from '@/lib/hooks/use-submit';
import { useNotification } from '@/lib/notifications';
import { AuthLayout } from '@/platform/routes/auth/auth-layout';
import { emailPayloadSchema, emailSearch } from '@/platform/routes/auth/validation';

/** Starts stateless account registration with an email verification link. */
export default function Register() {
    const showNotification = useNotification();
    const [searchParams] = useSearchParams();

    const form = useForm({
        defaultValues: { email: searchParams.get('email') ?? '' },
        resolver: zodResolver(emailPayloadSchema)
    });

    const email = useWatch({ control: form.control, name: 'email' });
    const submit = useFormSubmit(form, async (json) => {
        await api.post('/api/v1/auth/register', { json });
        showNotification('Check your inbox for the registration link.');
    });

    return (
        <AuthLayout>
            <title>Create Account | LongLink</title>
            <Stack gap={3}>
                <Separator />
                <Form form={form} noValidate onSubmit={submit}>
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
                    Already have an account? <Link href={`/login${emailSearch(email)}`}>Sign In</Link>
                </Text>
            </Stack>
        </AuthLayout>
    );
}
