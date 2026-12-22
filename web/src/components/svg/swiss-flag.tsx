import { ChalkFilter } from '@xlonglink/core/brand/drawing';
import { useId } from 'react';

export function SwissFlag() {
    const id = useId();
    return (
        <svg aria-hidden="true" className="size-10 sm:size-12" viewBox="0 0 60 60">
            <defs>
                <pattern
                    id={`${id}-red`}
                    width="7"
                    height="60"
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(32)"
                >
                    <rect width="7" height="60" fill="#96191b" />
                    <path d="M1 0Q0 32 2 60M5 0L4 41 5 60" stroke="#ff4141" strokeWidth="2.4" />
                </pattern>
                <ChalkFilter id={id} type="turbulence" baseFrequency={0.09} numOctaves={2} scale={2.4} />
            </defs>
            <g filter={`url(#${id})`} strokeLinecap="round" strokeLinejoin="round">
                <path
                    d="M6 9C22 1 37 13 54 5L53 51C36 59 22 46 6 55Z"
                    fill={`url(#${id}-red)`}
                    stroke="#ff6760"
                    strokeWidth="2"
                />
                <path d="M4 12L5 56M11 7Q18 4 29 7M33 54Q46 57 55 51" fill="none" stroke="#ff9991" />
                <path
                    d="M25 14L35 15V26L46 27V36L35 35L34 46L25 45V34L14 33V24L25 25Z"
                    fill="#fffaf0"
                    stroke="#fffaf0"
                />
            </g>
        </svg>
    );
}
