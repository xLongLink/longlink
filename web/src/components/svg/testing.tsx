import { amber } from '@xlonglink/core/brand';

import { Sketch } from '@/components/svg/sketch';

export function TestingSketch() {
    return (
        <Sketch>
            <g transform="rotate(-6 180 72)">
                <path fill="var(--sketch-graphite)" d="M115 15H242V132H115Z" />
                <path fill="#181819" d="M124 24H233V123H124ZM155 10H201V31H155Z" />
                <path d="M166 52H216M166 78H201M166 104H211" />
                <path stroke={amber} d="M136 50l7 7 12-15M136 76l7 7 12-15M136 102l7 7 12-15" />
            </g>
            <path d="M274 36H308M280 36V62L251 114Q247 124 261 124H325Q336 124 330 113L302 62V36" />
            <path stroke={amber} d="M266 91Q277 84 292 91T316 90M284 105h2m17 6h2m-14-34h2" />
        </Sketch>
    );
}
