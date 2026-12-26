import { CheckboxGroup, Field } from '@xlonglink/core/ui';

export function SolutionChoices({
    choices,
    value,
    onChange,
    disabled
}: {
    choices: ReadonlyMap<string, string>;
    value: string[];
    onChange: (ids: string[]) => void;
    disabled?: boolean;
}) {
    return (
        <Field label="Solutions">
            <CheckboxGroup
                value={value}
                onChange={onChange}
                disabled={disabled}
                options={Array.from(choices, ([id, name]) => ({
                    value: id,
                    label: name,
                    disabled: value.length >= 100 && !value.includes(id)
                }))}
            />
        </Field>
    );
}
