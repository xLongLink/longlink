import type { ReactNode } from 'react';
import { Stack } from '@xlonglink/core/ui';

interface PageContainerProps {
    children: ReactNode;
    gap?: number;
    wide?: boolean;
}

/** Centers Platform content without inheriting padding from its surrounding layout. */
export function PageContainer({ wide = false, children, gap = 0 }: PageContainerProps) {
    return (
        <Stack fill container={wide ? 'full' : 1056} gap={gap} padding={2}>
            {children}
        </Stack>
    );
}
