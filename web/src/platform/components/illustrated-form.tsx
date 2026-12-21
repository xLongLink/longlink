import type { ComponentProps, ReactNode } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { FormIllustration, type Illustration } from './form-illustration';
import { Form, Text, Stack, Button, Dialog, Heading } from '@xlonglink/core/ui';

interface IllustratedFormProps<T extends FieldValues, U extends FieldValues> {
    form: UseFormReturn<T, unknown, U>;
    title: string;
    heading?: string;
    illustration: Illustration;
    pending?: boolean;
    dismissible?: boolean;
    onSubmit: NonNullable<ComponentProps<'form'>['onSubmit']>;
    onClose: () => void;
    action: ReactNode;
    children: ReactNode;
}

export function IllustratedForm<T extends FieldValues, U extends FieldValues>(props: IllustratedFormProps<T, U>) {
    const { form, title, heading = title, illustration, dismissible, onSubmit, onClose, action, children } = props;
    const pending = props.pending ?? form.formState.isSubmitting;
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
                <Form form={form} noValidate onSubmit={onSubmit}>
                    <fieldset
                        aria-label={title}
                        aria-busy={props.pending}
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
                            <FormActions pending={pending} onClose={onClose} action={action} />
                        </Stack>
                    </fieldset>
                </Form>
                <div className="flex h-full items-center justify-center bg-radial-[at_50%_25%] from-[#1c1c1d] to-[#0e0e0f] p-6">
                    <FormIllustration name={illustration} />
                </div>
            </div>
        </Dialog>
    );
}

function FormActions({ pending, onClose, action }: { pending: boolean; onClose: () => void; action: ReactNode }) {
    return (
        <Stack direction="horizontal" wrap="wrap" align="center" justify="between" gap={2}>
            <Button variant="link" size={null} disabled={pending} onClick={onClose}>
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
    );
}
