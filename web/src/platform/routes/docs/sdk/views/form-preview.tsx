import type { ReactNode } from 'react';
import { Box } from '@xlonglink/core/ui';

export default function FormPreview({ children }: { children: ReactNode }) {
    return (
        <Box width="80%">
            <form onSubmit={(event) => event.preventDefault()}>{children}</form>
        </Box>
    );
}
