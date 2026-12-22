import { ChalkFilter, GraphitePattern } from '@xlonglink/core/brand/drawing';
import { type CSSProperties, useId } from 'react';

export function useTexture() {
    const id = useId();
    return {
        style: { '--sketch-graphite': `url(#${id}-graphite)` } as CSSProperties,
        filter: `url(#${id}-chalk)`,
        defs: (
            <defs>
                <GraphitePattern id={`${id}-graphite`} />
                <ChalkFilter id={`${id}-chalk`} type="turbulence" baseFrequency={0.12} scale={3.5} />
            </defs>
        )
    };
}
