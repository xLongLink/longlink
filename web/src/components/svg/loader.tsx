import { useSketchTexture } from '@xlonglink/core/brand/drawing';
import type { ReactNode } from 'react';

export function Loader({ children }: { children: ReactNode }) {
    const { defs, filter } = useSketchTexture('graphite');
    return (
        <svg aria-hidden="true" viewBox="-80 -80 160 160" className="size-full" fill="none" strokeLinecap="round">
            {defs}
            <g filter={filter}>{children}</g>
        </svg>
    );
}
