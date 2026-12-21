import { Form } from '@xlonglink/core/ui';
import type { ReactNode, SyntheticEvent } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';

export interface PlatformFormProps<T extends FieldValues, U extends FieldValues> {
    form: UseFormReturn<T, unknown, U>;
    onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void | Promise<void>;
    children: ReactNode;
}

export function PlatformForm<T extends FieldValues, U extends FieldValues>({
    form,
    onSubmit,
    children
}: PlatformFormProps<T, U>) {
    return (
        <Form
            form={form}
            noValidate
            onSubmit={(event) => {
                void onSubmit(event);
            }}
        >
            {children}
        </Form>
    );
}
