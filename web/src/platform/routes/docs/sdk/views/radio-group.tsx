import FormDocumentation from './form-documentation';
import { Field, RadioGroup } from '@xlonglink/core/ui';

/** Shows independently labeled radio options inside a named group. */
export function RadioGroupExample() {
    return (
        <Field name="plan" label="Plan" description="Choose a plan for this workspace.">
            <RadioGroup
                defaultValue="team"
                options={[
                    { value: 'solo', label: 'Solo' },
                    { value: 'team', label: 'Team' }
                ]}
            />
        </Field>
    );
}

/** Documents single-choice groups with caller-owned state. */
export default function RadioGroupPage() {
    return <FormDocumentation name="RadioGroup" preview={<RadioGroupExample />} />;
}
