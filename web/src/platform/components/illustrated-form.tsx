import { IllustratedLayout } from '@xlonglink/core/layouts';
import { Button, Dialog, Form, Heading, Stack, Text } from '@xlonglink/core/ui';
import type { ReactNode } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';

import { useFormSubmit } from '@/lib/hooks/use-submit';

interface IllustratedFormProps<T extends FieldValues, U extends FieldValues> {
    form: UseFormReturn<T, unknown, U>;
    onSubmit: (values: U) => Promise<void>;
    errorMessage: string | ((error: Error) => string);
    children: ReactNode;
    title: string;
    heading?: string;
    illustration: ReactNode;
    dismissible?: boolean;
    onClose: () => void;
    action: ReactNode;
}

export function IllustratedForm<T extends FieldValues, U extends FieldValues>(props: IllustratedFormProps<T, U>) {
    const { form, title, heading = title, illustration, dismissible, onSubmit, onClose, action, children } = props;
    const submit = useFormSubmit(form, onSubmit, props.errorMessage);
    const pending = form.formState.isSubmitting;
    const error = form.formState.errors.root?.message;

    return (
        <Dialog
            open
            size="lg"
            layout="custom"
            title={title}
            dismissible={dismissible}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
        >
            <IllustratedLayout illustration={illustration}>
                <Form form={form} noValidate onSubmit={submit}>
                    <fieldset
                        aria-label={title}
                        aria-busy={pending}
                        disabled={pending}
                        className="min-w-0 border-0 p-0"
                    >
                        <Stack gap={4}>
                            <Heading level={2} size={4} align="center">
                                {heading}
                            </Heading>
                            {children}
                            {Boolean(error) && (
                                <Text role="alert" tone="destructive" size="sm">
                                    {error}
                                </Text>
                            )}
                            <Stack direction="horizontal" wrap="wrap" align="center" justify="between" gap={2}>
                                <Button variant="link" disabled={pending} onClick={onClose}>
                                    Cancel
                                </Button>
                                {typeof action === 'string' ? (
                                    <Button type="submit" disabled={pending}>
                                        {action}
                                    </Button>
                                ) : (
                                    action
                                )}
                            </Stack>
                        </Stack>
                    </fieldset>
                </Form>
            </IllustratedLayout>
        </Dialog>
    );
}
