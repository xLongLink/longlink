import { amber } from '@xlonglink/core/brand';

import { Sketch } from '@/components/svg/sketch';

export function PrefixSketch() {
    return (
        <Sketch resource>
            <path d="M-40 27V-28H-10L0 -18H35V27Z" fill="var(--sketch-graphite)" />
            <path d="M-40 27L-32 -9H43L35 27Z" fill="#181819" />
            <path d="M-17 4L-10 10 -19 16M-4 16H8M23 1L15 19" stroke={amber} strokeWidth="3" />
        </Sketch>
    );
}
