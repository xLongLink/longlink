import { amber } from '@xlonglink/core/brand';

import { Servers } from './servers';
import { Sketch } from './sketch';

export function ComputeSpaceSketch() {
    return (
        <Sketch resource>
            <g transform="translate(7 0) scale(.47)" strokeWidth="4">
                <Servers />
            </g>
            <path d="M-32 -14l5 1M-32 2l5 1M-32 18l5 1" stroke={amber} strokeWidth="3" />
        </Sketch>
    );
}
