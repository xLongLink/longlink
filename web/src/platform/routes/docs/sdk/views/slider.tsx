import { Field, Slider } from '@xlonglink/core/ui';
import FormDocumentation from './form-documentation';

/** Shows a scalar slider with one native form value and associated feedback. */
export function SliderExample() {
    return (
        <Field name="progress" label="Progress" description="Percentage complete.">
            <Slider defaultValue={60} min={0} max={100} step={1} />
        </Field>
    );
}

/** Documents scalar and range values without exposing thumb composition. */
export default function SliderPage() {
    return <FormDocumentation name="Slider" preview={<SliderExample />} />;
}
