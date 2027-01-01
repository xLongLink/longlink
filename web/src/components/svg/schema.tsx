import { amber } from '@xlonglink/core/brand';

import { Sketch } from '@/components/svg/sketch';

export function SchemaSketch() {
    return (
        <Sketch resource>
            <g transform="rotate(-4)">
                <path d="M-26 -30H40V19H-26Z" fill="var(--sketch-graphite)" />
                <path d="M-39 -19H27V31H-39Z" fill="#181819" />
                <path d="M-39 7H27M-39 19H27M-17 -5V31M5 -5V31" />
            </g>
            <path d="M-39 -2L26 -7" stroke={amber} strokeWidth="3" />
        </Sketch>
    );
}
