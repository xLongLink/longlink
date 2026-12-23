import { amber, chalk } from '@xlonglink/core/brand';
import { Sketch } from '@xlonglink/core/brand/drawing';

export function PaperPlane() {
    return (
        <Sketch
            texture="graphite"
            aria-hidden="true"
            viewBox="0 0 156 90"
            className="w-32 lg:w-40"
            strokeWidth="2"
            color={chalk}
        >
            <path d="M4 65C49 107 83 25 48 43S68 104 105 47" strokeDasharray="6 7" />
            <path d="M80 29L150 6 126 65 110 44 100 57 99 37Z" fill="var(--sketch-graphite)" />
            <path d="M99 37L150 6 110 44 100 57Z" fill="#171717" stroke={amber} />
        </Sketch>
    );
}
