import * as core from '@xlonglink/core/ui';
import type { ComponentProps } from 'react';
import type { useForm } from './hooks/use-form';
import type { FieldValues } from 'react-hook-form';

export function Form<T extends FieldValues, U extends FieldValues>({
    form,
    ...props
}: Omit<ComponentProps<typeof core.Form>, 'form'> &
    ({ form?: never } | { form: ReturnType<typeof useForm<T, U>>; onSubmit?: never })) {
    if (!form) return <core.Form {...props} />;
    if (props.onSubmit) throw new Error('Form accepts either form or onSubmit.');
    return (
        <core.Form
            noValidate={Boolean(form.schema)}
            {...props}
            form={form}
            onSubmit={(event) => {
                void form.onSubmit(event);
            }}
        />
    );
}
