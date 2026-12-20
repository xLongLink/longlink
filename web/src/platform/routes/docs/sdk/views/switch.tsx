import { useState } from 'react';
import { Field, Switch } from '@xlonglink/core/ui';
import FormDocumentation from './form-documentation';

/** Shows a labeled boolean preference. */
export function SwitchExample() {
    const [checked, setChecked] = useState(true);
    return (
        <Field name="notifications" label="Email notifications" description="Receive an email when an order changes.">
            <Switch value={checked} onChange={setChecked} />
        </Field>
    );
}

/** Documents controlled and uncontrolled boolean preferences. */
export default function SwitchPage() {
    return <FormDocumentation name="Switch" preview={<SwitchExample />} />;
}
