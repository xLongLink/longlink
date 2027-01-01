import { amber } from '@xlonglink/core/brand';

import { Sketch } from '@/components/svg/sketch';

export function MembersSketch() {
    return (
        <Sketch resource>
            {[-23, 23, 0].map((x) => (
                <g key={x} transform={`translate(${x} ${x === 0 ? 6 : -4})`}>
                    <circle cy="-14" r="11" fill="var(--sketch-graphite)" />
                    <path d="M-18 25Q-18 1 0 1T18 25Z" fill="#181819" />
                </g>
            ))}
            <path d="M-8 20L-2 26 9 13" stroke={amber} strokeWidth="3" />
        </Sketch>
    );
}
