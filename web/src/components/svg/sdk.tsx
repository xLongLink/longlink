import { amber } from '@xlonglink/core/brand';
import { Box } from 'lucide-react';

import { Sketch } from '@/components/svg/sketch';

export function SdkSketch() {
    return (
        <Sketch>
            <rect x="130" y="10" width="180" height="105" rx="7" fill="#181819" />
            <path fill="var(--sketch-graphite)" d="M130 115H310L330 129H110Z" />
            <path d="M110 129Q112 134 119 134H321Q328 134 330 129M201 116L197 123H243L239 116" />
            <path d="M173 47L155 63 173 79M267 47L285 63 267 79" />
            <Box x={186} y={29} size={68} color={amber} strokeWidth={1.3} />
        </Sketch>
    );
}
