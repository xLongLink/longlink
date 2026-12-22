import { CardSketch } from './card';

export function SettingsSketch() {
    return (
        <CardSketch accent="M79 37L94 53 125 10M113 -9L124 -18M98 -15L99 -29">
            <g transform="rotate(-6)">
                <path d="M-96 -55H104V66H-96Z" fill="var(--sketch-graphite)" />
                <path d="M-103 -62H97V59H-103Z" fill="#181819" />
                <path d="M-103 -40H97M-90 -51h2m9 0h2m9 0h2" strokeWidth="3" />
                {[-16, 10, 36].map((offsetY, index) => (
                    <g key={offsetY} transform={`translate(0 ${offsetY})`}>
                        <path d="M-79 0H72" />
                        <circle cx={[-37, 39, -9][index]} r="8" fill="var(--sketch-graphite)" />
                    </g>
                ))}
            </g>
        </CardSketch>
    );
}
