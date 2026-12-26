import { chalk } from '@xlonglink/core/brand';
import * as drawing from '@xlonglink/core/brand/drawing';
import type { ReactNode } from 'react';

export function Sketch({
    children,
    compact = false,
    resource = false
}: {
    children: ReactNode;
    compact?: boolean;
    resource?: boolean;
}) {
    return (
        <drawing.Sketch
            texture="graphite"
            aria-hidden="true"
            viewBox={resource ? '-55 -44 110 88' : compact ? '20 -18 400 180' : '0 0 440 144'}
            className={resource ? 'min-w-0 flex-1' : 'mx-auto w-full max-w-lg'}
            color={chalk}
            strokeWidth={resource ? 2 : compact ? 5 : 2.4}
        >
            {children}
        </drawing.Sketch>
    );
}
