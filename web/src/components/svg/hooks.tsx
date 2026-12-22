import { amber } from '@xlonglink/core/brand';
import { Braces } from 'lucide-react';

import { Sketch } from './sketch';

export function HooksSketch({ compact = false }: { compact?: boolean }) {
    return (
        <Sketch compact={compact}>
            <Braces x={176} y={28} size={88} />
            <path d="M111 66C122 3 301 -7 332 59M330 81C302 143 136 145 109 84" />
            <path stroke={amber} d="M313 52L333 60 338 39M103 104L108 83 129 92" />
        </Sketch>
    );
}
