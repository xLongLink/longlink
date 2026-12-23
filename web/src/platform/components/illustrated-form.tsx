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
            <div className="grid min-h-full grid-cols-1 items-center sm:grid-cols-2">
                <Form form={form} noValidate onSubmit={submit}>
                    <fieldset
                        aria-label={title}
                        aria-busy={pending}
                        disabled={pending}
                        className="min-w-0 border-0 p-0"
                    >
                        <Stack gap={4} padding={6}>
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
                <div className="flex h-full items-center justify-center bg-radial-[at_50%_25%] from-[#1c1c1d] to-[#0e0e0f] p-6">
                    <div className="aspect-40/23 w-full max-w-80">{illustration}</div>
                </div>
            </div>
        </Dialog>
    );
}
