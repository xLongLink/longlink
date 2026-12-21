import type { ReactNode } from 'react';
import { Box, Stack } from '@xlonglink/core/ui';

interface PageContainerProps {
    children: ReactNode;
    gap?: number;
    wide?: boolean;
    fill?: boolean;
}

/** Centers Platform content without inheriting padding from its surrounding layout. */
export function PageContainer({ wide = false, fill = false, children, gap = 0 }: PageContainerProps) {
    return (
        <Box
            data-page-container=""
            justify="center"
            height={fill ? '100%' : undefined}
            minHeight={fill ? 0 : undefined}
        >
            <Box width="100%" maxWidth={wide ? undefined : 1056}>
                <Stack gap={gap} padding={2}>
                    {children}
                </Stack>
            </Box>
        </Box>
    );
}
