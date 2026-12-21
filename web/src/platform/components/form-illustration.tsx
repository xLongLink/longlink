import { Sketch, SketchDefs } from './sketch-cards';
import { container, deployment, gauge, servers } from './sketches';

const drawings = {
    solution: container,
    registry: deployment,
    capacity: gauge,
    compute: {
        drawing: (
            <>
                {servers}
                <circle cx="69" cy="24" r="33" fill="#141415" />
            </>
        ),
        accent: 'M69 5L68 43M50 25L87 23M94 -15L105 -26M77 -22L80 -37'
    },
    organization: {
        drawing: (
            <>
                {['translate(-65 0) rotate(-14)', 'translate(57 -2) rotate(12)', 'translate(-5 8) rotate(-4)'].map(
                    (transform) => (
                        <g key={transform} transform={transform}>
                            <path d="M-39 -54H46V62H-39Z" fill="url(#graphite)" />
                            <path d="M-44 -59L41 -60 40 56H-44Z" fill="#181819" />
                            <path d="M-13 -49H10" strokeWidth="4" />
                            <circle cx="-2" cy="-18" r="15" fill="url(#graphite)" />
                            <path d="M-29 25C-28 -7 24 -7 25 25Z" fill="url(#graphite)" />
                            <path d="M-20 39L15 38" opacity=".65" />
                        </g>
                    )
                )}
                <circle cx="85" cy="42" r="26" fill="#141415" />
            </>
        ),
        accent: 'M84 27L86 57M70 43L100 41M-19 -66L-26 -77M-5 -68L-3 -80M10 -66L16 -76'
    },
    invite: {
        drawing: (
            <g transform="translate(-18 4) rotate(-7)">
                <path d="M-85 -14L-1 -78 85 -14V61H-85Z" fill="url(#graphite)" />
                <path d="M-66 23L-61 -52 65 -49 62 27Z" fill="#181819" />
                <path d="M-41 -32H9M-41 -17H37M-41 -3H18" opacity=".75" />
                <path d="M-85 -14L0 29 85 -14V61H-85Z" fill="#212122" />
                <path d="M-85 61L-17 21M18 21L85 61" />
            </g>
        ),
        accent: 'M51 -38L119 -66 94 -3 78 -25 67 -12 68 -30ZM68 -30L112 -62 78 -25M52 -17L38 -9M47 -29L28 -24'
    },
    settings: {
        drawing: (
            <g transform="rotate(-6)">
                <path d="M-96 -55H104V66H-96Z" fill="url(#graphite)" />
                <path d="M-103 -62H97V59H-103Z" fill="#181819" />
                <path d="M-103 -40H97M-90 -51h2m9 0h2m9 0h2" strokeWidth="3" />
                {[-16, 10, 36].map((offsetY, index) => (
                    <g key={offsetY} transform={`translate(0 ${offsetY})`}>
                        <path d="M-79 0H72" />
                        <circle cx={[-37, 39, -9][index]} r="8" fill="url(#graphite)" />
                    </g>
                ))}
            </g>
        ),
        accent: 'M79 37L94 53 125 10M113 -9L124 -18M98 -15L99 -29'
    },
    tags: {
        drawing: (
            <g transform="rotate(-9)">
                <path d="M-103 -39H-68L-48 -60H77V18L39 50H-103Z" fill="url(#graphite)" />
                <path d="M-99 -28H38L87 14 40 59H-99Z" fill="url(#graphite)" />
                <path d="M-106 -36H35L83 7 36 52H-106Z" fill="#181819" />
                <circle cx="49" cy="7" r="8" />
                <path d="M49 7C132 10 137 -66 96 -54Q74 -47 79 -29" />
                <path d="M-14 -5H21M-14 12H10" opacity=".7" />
            </g>
        ),
        accent: 'M-69 -6L-72 39M-47 -10L-50 36M-83 11L-35 4M-85 29L-37 22'
    }
};

export type Illustration = keyof typeof drawings;

export function FormIllustration({ name }: { name: Illustration }) {
    return (
        <div className="aspect-40/23 w-full max-w-80">
            <SketchDefs />
            <Sketch {...drawings[name]} />
        </div>
    );
}
