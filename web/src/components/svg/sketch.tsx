import { chalk } from '@xlonglink/core/brand';
import type { ReactNode } from 'react';

import { useTexture } from './use-texture';

export function Sketch({
    children,
    compact = false,
    resource = false
}: {
    children: ReactNode;
    compact?: boolean;
    resource?: boolean;
}) {
    const texture = useTexture();
    return (
        <svg
            aria-hidden="true"
            viewBox={resource ? '-55 -44 110 88' : compact ? '20 -18 400 180' : '0 0 440 144'}
            className={resource ? 'min-w-0 flex-1' : 'mx-auto w-full max-w-lg'}
            fill="none"
            color={chalk}
            stroke="currentColor"
            strokeWidth={resource ? 2 : compact ? 5 : 2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            {texture.defs}
            <g style={texture.style} filter={texture.filter}>
                {children}
            </g>
        </svg>
    );
}
