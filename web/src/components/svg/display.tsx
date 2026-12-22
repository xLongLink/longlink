import { amber } from '@xlonglink/core/brand';

import { Sketch } from './sketch';

export function DisplaySketch({ compact = false }: { compact?: boolean }) {
    return (
        <Sketch compact={compact}>
            <path d="M69 24H239V120H69ZM70 104L124 52 170 97 199 69 239 112M263 42H369M263 62H346M263 82H367M263 102H312" />
            <circle cx="172" cy="51" r="13" stroke={amber} />
        </Sketch>
    );
}
