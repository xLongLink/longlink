import { amber } from '@xlonglink/core/brand';
import { Bot, Wrench } from 'lucide-react';

import { Sketch } from '@/components/svg/sketch';

export function McpSketch() {
    return (
        <Sketch>
            <Bot x={58} y={34} size={74} />
            <Wrench x={313} y={39} size={65} />
            <path d="M144 72H185M254 72H302" />
            <path stroke={amber} d="M184 52H213V92H184ZM213 62H226M213 82H226M232 52H255V92H232Z" />
        </Sketch>
    );
}
