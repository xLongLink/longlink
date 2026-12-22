import { amber, chalk } from '@xlonglink/core/brand';
import { ChalkFilter } from '@xlonglink/core/brand/drawing';
import { useId } from 'react';

export function Technology({ name, outline, accent }: { name: string; outline: string; accent: string }) {
    const id = useId();
    return (
        <svg
            aria-label={name}
            role="img"
            viewBox="0 0 120 120"
            className="size-full"
            fill="none"
            stroke={chalk}
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <defs>
                <ChalkFilter id={id} type="turbulence" baseFrequency={0.09} numOctaves={2} scale={2.4} />
            </defs>
            <g filter={`url(#${id})`}>
                <path d={outline} />
                <path d={accent} stroke={amber} strokeWidth="6" />
            </g>
        </svg>
    );
}
