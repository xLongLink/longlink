import { amber } from '@xlonglink/core/brand';

import { Sketch } from './sketch';

export function ChartsSketch({ compact = false }: { compact?: boolean }) {
    return (
        <Sketch compact={compact}>
            <path d="M56 17V125H389" />
            {[31, 58, 46, 76, 64, 94].map((h, i) => (
                <rect key={h} x={79 + i * 51} y={124 - h} width="31" height={h} fill="var(--sketch-graphite)" />
            ))}
            <path stroke={amber} strokeWidth="4" d="M76 82L146 46 197 60 248 30 299 44 371 12M347 10L372 12 360 34" />
        </Sketch>
    );
}
