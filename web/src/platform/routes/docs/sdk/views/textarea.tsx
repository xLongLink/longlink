import FormDocumentation from './form-documentation';
import { Field, Textarea } from '@xlonglink/core/ui';

/** Shows an uncontrolled textarea with an associated label. */
export function TextareaExample() {
    return (
        <Field name="notes" label="Notes" description="Instructions for fulfilling this order.">
            <Textarea rows={4} placeholder="Add order notes" />
        </Field>
    );
}

export default function TextareaPage() {
    return <FormDocumentation name="Textarea" preview={<TextareaExample />} />;
}
