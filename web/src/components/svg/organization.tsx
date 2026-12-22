import { CardSketch } from './card';

export function OrganizationSketch() {
    return (
        <CardSketch accent="M84 27L86 57M70 43L100 41M-19 -66L-26 -77M-5 -68L-3 -80M10 -66L16 -76">
            {['translate(-65 0) rotate(-14)', 'translate(57 -2) rotate(12)', 'translate(-5 8) rotate(-4)'].map(
                (transform) => (
                    <g key={transform} transform={transform}>
                        <path d="M-39 -54H46V62H-39Z" fill="var(--sketch-graphite)" />
                        <path d="M-44 -59L41 -60 40 56H-44Z" fill="#181819" />
                        <path d="M-13 -49H10" strokeWidth="4" />
                        <circle cx="-2" cy="-18" r="15" fill="var(--sketch-graphite)" />
                        <path d="M-29 25C-28 -7 24 -7 25 25Z" fill="var(--sketch-graphite)" />
                        <path d="M-20 39L15 38" opacity=".65" />
                    </g>
                )
            )}
            <circle cx="85" cy="42" r="26" fill="#141415" />
        </CardSketch>
    );
}
