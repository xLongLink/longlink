import { useState } from 'react';
import FormDocumentation from './form-documentation';
import { Field, Checkbox } from '@xlonglink/core/ui';

/** Shows a checkbox whose visible label activates the control. */
export function CheckboxExample() {
    const [checked, setChecked] = useState(true);
    return (
        <Field name="approved" label="Approved" description="Mark this order as ready for fulfillment.">
            <Checkbox value={checked} onChange={setChecked} />
        </Field>
    );
}

/** Documents checked state and native checkbox submission. */
export default function CheckboxPage() {
    return <FormDocumentation name="Checkbox" preview={<CheckboxExample />} />;
}
