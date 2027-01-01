import { amber } from '@xlonglink/core/brand';

import { Sketch } from '@/components/svg/sketch';

export function ViewsSketch() {
    return (
        <Sketch>
            <path fill="var(--sketch-graphite)" d="M93 37H304V130H93Z" />
            <path fill="#181819" d="M114 25H325V118H114Z" />
            <path fill="#181819" d="M135 13H346V106H135Z" />
            <path d="M135 34H346M146 24h2m8 0h2m8 0h2M195 34V106M147 50H179M147 63H169M210 48H327V68H210ZM210 82H261" />
            <path stroke={amber} d="M275 73L284 119 294 105 311 123 320 114 302 97 321 92Z" fill="#181819" />
        </Sketch>
    );
}
