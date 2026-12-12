import { useId } from 'react';
import { FieldFrame } from './field';
import { bindField } from './binding';
import type * as fields from './fields';
import { FieldLabel } from '@/components/shadcn/field';
import * as radio from '@/components/shadcn/radio-group';
import type { RadioGroup as RadioGroupPrimitive } from '@base-ui/react/radio-group';

/** Builds a named radio group from string options with independent option labels. */
function RadioGroupControl({
    options,
    label,
    description,
    error,
    ref,
    ...props
}: fields.FieldProps &
    Omit<RadioGroupPrimitive.Props<string>, 'children' | 'className' | 'style' | 'render' | 'ref' | 'inputRef'> & {
        options: readonly fields.FormOption[];
        ref?: RadioGroupPrimitive.Props<string>['inputRef'];
    }) {
    const optionId = useId();

    return (
        <FieldFrame field={{ ...props, label, description, error }} disabled={props.disabled} form={props.form} group>
            {(field) => (
                <radio.RadioGroup
                    {...props}
                    {...field}
                    inputRef={ref}
                    className={undefined}
                    style={undefined}
                    render={undefined}
                >
                    {options.map((option, index) => (
                        <FieldLabel
                            key={option.value}
                            htmlFor={`${optionId}-${index}`}
                            className="cursor-pointer has-data-disabled:cursor-not-allowed"
                        >
                            <radio.RadioGroupItem
                                id={`${optionId}-${index}`}
                                value={option.value}
                                disabled={option.disabled}
                                aria-invalid={field['aria-invalid']}
                            />
                            {option.label}
                        </FieldLabel>
                    ))}
                </radio.RadioGroup>
            )}
        </FieldFrame>
    );
}

export const RadioGroup = bindField(RadioGroupControl, 'choice');
