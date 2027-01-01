import { amber } from '@xlonglink/core/brand';

import { Sketch } from '@/components/svg/sketch';

export function ServiceSketch() {
    return (
        <Sketch resource>
            <path d="M-32 -17L0 -33 32 -17 0 0Z" fill="var(--sketch-graphite)" />
            <path d="M-32 -17V17L0 34V0Z" fill="#181819" />
            <path d="M0 0L32 -17V17L0 34Z" fill="var(--sketch-graphite)" />
            <path d="M-22 -2V15L-10 13Z" stroke={amber} strokeWidth="3" />
        </Sketch>
    );
}
