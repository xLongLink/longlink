import { Link } from '@/components/ui/link';
import type { ComponentProps, ReactNode } from 'react';
import { Form, Text, Stack, Button, Dialog, Heading } from '@xlonglink/core/ui';
import { FormProvider, type FieldValues, type UseFormReturn } from 'react-hook-form';

type IllustratedFormProps<T extends FieldValues, U> = {
    form: UseFormReturn<T, unknown, U>;
    title: string;
    heading?: string;
    image: { src: string; width: number; height: number };
    pending?: boolean;
    dismissible?: boolean;
    onSubmit: NonNullable<ComponentProps<'form'>['onSubmit']>;
    onClose: () => void;
    action: ReactNode;
    children: ReactNode;
};

export function IllustratedForm<T extends FieldValues, U>({
    form,
    title,
    heading = title,
    image,
    pending = form.formState.isSubmitting,
    dismissible,
    onSubmit,
    onClose,
    action,
    children
}: IllustratedFormProps<T, U>) {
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
                <FormProvider {...form}>
                    <Form noValidate aria-busy={pending} onSubmit={onSubmit}>
                        <fieldset aria-label={title} disabled={pending} className="min-w-0 border-0 p-0">
                            <Stack gap={4} padding={6}>
                                <Heading level={2} size={4} align="center">
                                    {heading}
                                </Heading>
                                {children}
                                {error && (
                                    <Text role="alert" tone="destructive" size="sm">
                                        {error}
                                    </Text>
                                )}
                                <Stack direction="horizontal" wrap="wrap" align="center" justify="between" gap={2}>
                                    <Link disabled={pending} onClick={onClose}>
                                        Cancel
                                    </Link>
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
                </FormProvider>
                <div className="flex h-full items-center justify-center bg-black/10 p-6 dark:bg-black/20">
                    <img
                        {...image}
                        alt=""
                        decoding="async"
                        className="w-full max-w-72 object-contain invert dark:invert-0"
                    />
                </div>
            </div>
        </Dialog>
    );
}
