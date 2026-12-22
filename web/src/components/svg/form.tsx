import { amber } from '@xlonglink/core/brand';

import { Sketch } from './sketch';

export function FormSketch({ compact = false }: { compact?: boolean }) {
    return (
        <Sketch compact={compact}>
            <path d="M111 18H329V51H111ZM111 68H132V89H111ZM150 79H240M111 105H132V126H111ZM150 116H213" />
            <path
                stroke={amber}
                d="M128 26V43M120 26H136M120 43H136M115 77L123 84 140 62M285 103H317A12 12 0 0 1 317 127H285A12 12 0 0 1 285 103Z"
            />
            <circle cx="316" cy="115" r="7" fill={amber} stroke="none" />
        </Sketch>
    );
}
