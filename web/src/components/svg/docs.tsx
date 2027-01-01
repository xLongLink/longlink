import { amber } from '@xlonglink/core/brand';
import { Rocket } from 'lucide-react';

import { Sketch } from '@/components/svg/sketch';

export function DocsSketch() {
    return (
        <Sketch>
            <path d="M35 121Q90 83 152 116T278 106Q334 75 407 112M78 98V70H112V98M294 96V55H327V91M305 66h9m-9 10h9M132 26v14m-7-7h14M350 32v16m-8-8h16" />
            <Rocket x={182} y={14} size={77} />
            <path stroke={amber} d="M198 82Q181 108 137 121M187 78L157 97M204 93L191 110" />
        </Sketch>
    );
}
