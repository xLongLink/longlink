import { amber } from '@xlonglink/core/brand';

import { Sketch } from '@/components/svg/sketch';

export function SolutionsSketch() {
    return (
        <Sketch resource>
            <g transform="rotate(-5)">
                <path d="M-31 -32H43V21H-31Z" fill="var(--sketch-graphite)" />
                <path d="M-41 -23H33V30H-41Z" fill="#181819" />
                <path d="M-41 -10H33M-34 -17h1m6 0h1m6 0h1" />
            </g>
            <path d="M-16 5L-24 12 -16 19M8 3L16 9 8 16M0 1L-7 21" stroke={amber} strokeWidth="3" />
        </Sketch>
    );
}
