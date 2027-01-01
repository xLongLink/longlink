import { amber } from '@xlonglink/core/brand';
import { Database } from 'lucide-react';

import { Sketch } from '@/components/svg/sketch';

export function DatabaseSketch() {
    return (
        <Sketch>
            <path d="M65 19H182V83H65ZM65 40H182M65 61H182M101 40V83M119 96H233V130H119ZM119 113H233M156 96V130" />
            <Database x={282} y={29} size={90} />
            <path stroke={amber} d="M183 51H221V74H276M234 113H255V74M197 51v-6m0 6v6" />
        </Sketch>
    );
}
