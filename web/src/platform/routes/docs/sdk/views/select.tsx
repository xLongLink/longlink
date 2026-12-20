import { Field, Select } from '@xlonglink/core/ui';
import FormDocumentation from './form-documentation';

/** Shows labeled options rather than public popup composition. */
export function SelectExample() {
    return (
        <Field name="status" label="Status" description="Choose the current order status.">
            <Select
                defaultValue="open"
                options={[
                    { value: 'open', label: 'Open' },
                    { value: 'closed', label: 'Closed' }
                ]}
            />
        </Field>
    );
}

/** Documents options-based selection with native form values. */
export default function SelectPage() {
    return <FormDocumentation name="Select" preview={<SelectExample />} />;
}
