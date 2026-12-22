import { ChalkFilter } from '@xlonglink/core/brand/drawing';
import { type ReactNode, useId } from 'react';

export function Loader({ children }: { children: ReactNode }) {
    const id = useId();
    return (
        <svg aria-hidden="true" viewBox="-80 -80 160 160" className="size-full" fill="none" strokeLinecap="round">
            <defs>
                <ChalkFilter id={id} type="turbulence" baseFrequency={0.12} scale={3.5} />
            </defs>
            <g filter={`url(#${id})`}>{children}</g>
        </svg>
    );
}
