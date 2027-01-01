import { amber } from '@xlonglink/core/brand';
import { KeyRound } from 'lucide-react';

import { Sketch } from '@/components/svg/sketch';

export function EnvironmentsSketch() {
    return (
        <Sketch>
            <KeyRound x={71} y={42} size={65} />
            <path d="M164 34H356M164 72H356M164 110H356" />
            {[216, 303, 247].map((x, i) => (
                <circle key={x} cx={x} cy={34 + i * 38} r="12" fill="#181819" stroke={amber} />
            ))}
        </Sketch>
    );
}
