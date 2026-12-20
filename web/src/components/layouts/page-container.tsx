import { cn } from '@/lib/classes';
import type { ReactNode } from 'react';

type PageContainerProps = { children: ReactNode; gap?: number; wide?: boolean; fill?: boolean };

/** Centers Platform content without inheriting padding from its surrounding layout. */
export function PageContainer({ wide = false, fill = false, children, gap = 0 }: PageContainerProps) {
    return (
        <div
            className={cn(
                'platform-page-container mx-auto flex w-full flex-col p-2',
                wide ? 'max-w-none' : 'max-w-[1056px]',
                fill && 'h-full min-h-0'
            )}
            style={{ gap: `calc(var(--spacing) * ${gap})` }}
        >
            {children}
        </div>
    );
}
