import { amber } from '@xlonglink/core/brand';

import { Sketch } from '@/components/svg/sketch';

export function StorageSketch() {
    return (
        <Sketch>
            <path fill="var(--sketch-graphite)" d="M133 122L122 28H182L199 44H302V122Z" />
            <path fill="#181819" d="M166 91L152 21 220 10 237 91ZM206 94L217 14 282 24 270 98Z" />
            <path d="M231 34l34 5M229 48l26 4M168 34l32-6" />
            <path fill="#242425" d="M133 122L153 63 322 60 302 122Z" />
            <path stroke={amber} d="M81 101V41M65 57L81 41 97 57M361 41V101M345 85L361 101 377 85" />
        </Sketch>
    );
}
