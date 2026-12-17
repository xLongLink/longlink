import { Input } from '@xlonglink/core/views';
import FormDocumentation from './form-documentation';

/** Shows a native text input with control-owned labeling and feedback. */
export function InputExample() {
    return <Input name="name" label="Name" description="The order name." defaultValue="New order" required />;
}

/** Documents native input behavior and schema-backed forms. */
export default function InputPage() {
    return <FormDocumentation name="Input" preview={<InputExample />} />;
}
