import { amber } from '@xlonglink/core/brand';

import { Sketch } from '@/components/svg/sketch';

export function ScaleToZeroSketch() {
    return (
        <Sketch resource>
            <path d="M-39 -31V28H41M-31 -20H-9V-4H10V12H23" />
            <path d="M23 12V28H39M17 21L23 28 29 21" stroke={amber} strokeWidth="3" />
        </Sketch>
    );
}
