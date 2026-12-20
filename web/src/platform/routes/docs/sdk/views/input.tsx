import { Field, Input } from '@xlonglink/core/ui';
import FormDocumentation from './form-documentation';

/** Shows a native text input with a field label and description. */
export function InputExample() {
    return (
        <Field name="name" label="Name" description="The order name." required>
            <Input defaultValue="New order" />
        </Field>
    );
}

/** Documents native input behavior and schema-backed forms. */
export default function InputPage() {
    return <FormDocumentation name="Input" preview={<InputExample />} />;
}
