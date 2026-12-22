import { amber } from '@xlonglink/core/brand';

import { Sketch } from './sketch';

export function MapsSketch({ compact = false }: { compact?: boolean }) {
    return (
        <Sketch compact={compact}>
            <path fill="var(--sketch-graphite)" d="M70 36L170 12 270 36 370 12V109L270 133 170 109 70 133Z" />
            <path d="M170 12V109M270 36V133M72 64L170 38 270 89 369 62M110 28L140 116M237 28L213 117" />
            <path stroke={amber} strokeDasharray="5 6" strokeWidth="4" d="M104 103C181 14 225 147 317 77" />
            <path stroke={amber} fill="#181819" d="M317 77Q296 54 296 41A21 21 0 0 1 338 41Q338 54 317 77Z" />
            <circle cx="317" cy="41" r="7" stroke={amber} />
        </Sketch>
    );
}
