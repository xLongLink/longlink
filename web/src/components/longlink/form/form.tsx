import type { PublicProps } from '../props';
import type { ComponentProps } from 'react';
import type { useForm } from '../hooks/use-form';
import { FormProvider, type FieldValues } from 'react-hook-form';

export { Controller } from 'react-hook-form';

type NativeProps = PublicProps<
    Omit<ComponentProps<'form'>, 'action' | 'method' | 'encType' | 'target' | 'acceptCharset'>
>;

export function Form<T extends FieldValues, U extends FieldValues>({
    form,
    onReset,
    ...props
}: NativeProps & ({ form?: never } | { form: ReturnType<typeof useForm<T, U>>; onSubmit?: never })) {
    if (!form) return <form {...props} onReset={onReset} />;
    if (props.onSubmit) throw new Error('Form accepts either form or onSubmit.');

    return (
        <FormProvider {...form}>
            <form
                noValidate={!!form.schema}
                {...props}
                aria-busy={form.formState.isSubmitting || undefined}
                onSubmit={form.onSubmit}
                onReset={(event) => {
                    onReset?.(event);
                    if (event.defaultPrevented) return;
                    event.preventDefault();
                    form.reset();
                }}
            />
        </FormProvider>
    );
}
