import { amber } from '@xlonglink/core/brand';
import { Globe, LockKeyhole } from 'lucide-react';

import { Sketch } from '@/components/svg/sketch';

export function RoutesSketch() {
    return (
        <Sketch>
            <Globe x={37} y={46} size={54} />
            <path d="M103 73H167M229 73H315M237 73Q260 73 260 49T283 25H315M237 73Q260 73 260 96T283 119H315M326 13h65v24h-65zM326 61h65v24h-65zM326 107h65v24h-65z" />
            <LockKeyhole x={170} y={45} size={54} />
            <path stroke={amber} d="M104 73H167M229 73H315M302 61L315 73 302 84" />
        </Sketch>
    );
}
