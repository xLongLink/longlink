import { amber } from '@xlonglink/core/brand';
import { Cloud, Server } from 'lucide-react';

import { Servers } from '@/components/svg/servers';
import { Sketch } from '@/components/svg/sketch';

export function ComputeSketch() {
    return (
        <Sketch>
            <Cloud x={31} y={32} size={80} />
            <g transform="translate(230 72) scale(.74)">
                <Servers />
            </g>
            <path stroke={amber} d="M111 72H149M286 72H317V31H337M317 72H337M317 72V113H337" />
            {[12, 53, 94].map((y) => (
                <Server key={y} x={346} y={y} size={37} />
            ))}
        </Sketch>
    );
}
