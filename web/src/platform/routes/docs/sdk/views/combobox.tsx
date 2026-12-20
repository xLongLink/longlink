import FormDocumentation from './form-documentation';
import { Field, Combobox } from '@xlonglink/core/ui';

/** Shows searchable labels with stable submitted values. */
export function ComboboxExample() {
    return (
        <Field name="status" label="Status" description="Search for an order status.">
            <Combobox
                placeholder="Search statuses"
                options={[
                    { value: 'open', label: 'Open' },
                    { value: 'closed', label: 'Closed' }
                ]}
            />
        </Field>
    );
}

/** Documents search and multiple selection without exposing chips or popup internals. */
export default function ComboboxPage() {
    return <FormDocumentation name="Combobox" preview={<ComboboxExample />} />;
}
