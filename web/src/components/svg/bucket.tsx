import { amber } from '@xlonglink/core/brand';

import { Sketch } from '@/components/svg/sketch';

export function BucketSketch() {
    return (
        <Sketch resource>
            <path d="M-34 -22L-25 27Q0 41 25 27L34 -22Z" fill="var(--sketch-graphite)" />
            <ellipse cy="-22" rx="34" ry="11" fill="#181819" />
            <path d="M-29 -22Q0 -10 29 -22" />
            <path d="M-30 -8C-45 33 45 33 30 -8" stroke={amber} strokeWidth="3" />
        </Sketch>
    );
}
