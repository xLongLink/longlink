import { amber } from '@xlonglink/core/brand';

import { Sketch } from './sketch';

export function ActionSketch({ compact = false }: { compact?: boolean }) {
    return (
        <Sketch compact={compact}>
            <path fill="var(--sketch-graphite)" d="M128 49H313V105H128Z" />
            <path fill="#181819" d="M121 41H306V97H121Z" />
            <path d="M173 69H239M224 54L240 69 224 84" />
            <path
                stroke={amber}
                fill="#181819"
                d="M266 68L279 122 290 106 314 131 325 120 302 96 322 87ZM267 26V12M304 33L319 19M232 31L221 17"
            />
        </Sketch>
    );
}
