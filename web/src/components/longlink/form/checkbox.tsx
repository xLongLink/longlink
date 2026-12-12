import { FieldFrame } from './field';
import { bindField } from './binding';
import type * as fields from './fields';
import type { ComponentProps } from 'react';
import * as checkbox from '@/components/shadcn/checkbox';

/** Keeps checked state and native form participation inside the installed checkbox. */
function CheckboxControl({
    label,
    description,
    error,
    ...props
}: Omit<ComponentProps<typeof checkbox.Checkbox>, 'children' | 'className' | 'style' | 'render'> & fields.FieldProps) {
    return (
        <FieldFrame
            field={{ ...props, label, description, error }}
            disabled={props.disabled}
            form={props.form}
            horizontal
        >
            {(field) => (
                <checkbox.Checkbox {...props} {...field} className={undefined} style={undefined} render={undefined} />
            )}
        </FieldFrame>
    );
}

export const Checkbox = bindField(CheckboxControl, 'checked');
