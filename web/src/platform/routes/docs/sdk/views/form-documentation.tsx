import ViewLayout from './view-layout';
import type { ReactNode } from 'react';
import { Box } from '@xlonglink/core/ui';

/** Keeps form previews editable and documents the same API published to Solution authors. */
export default function FormDocumentation({
    name,
    preview
}: {
    name: 'Input' | 'Textarea' | 'Checkbox' | 'Switch' | 'Select' | 'Combobox' | 'RadioGroup' | 'Slider';
    preview: ReactNode;
}) {
    return (
        <ViewLayout
            name={name}
            example={{
                title: name,
                preview: (
                    <Box width="80%">
                        <form onSubmit={(event) => event.preventDefault()}>{preview}</form>
                    </Box>
                )
            }}
        />
    );
}
