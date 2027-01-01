import { amber } from '@xlonglink/core/brand';

import { Sketch } from '@/components/svg/sketch';

export function PostgresSketch() {
    return (
        <Sketch resource>
            <path d="M-32 -24V24C-32 40 32 40 32 24V-24Z" fill="var(--sketch-graphite)" />
            <ellipse cy="-24" rx="32" ry="11" fill="#242425" />
            <path d="M-32 -8C-32 8 32 8 32 -8M-32 8C-32 24 32 24 32 8" />
            <path d="M17 -7l6 -2M17 9l6 -2M17 25l6 -2" stroke={amber} strokeWidth="3" />
        </Sketch>
    );
}
