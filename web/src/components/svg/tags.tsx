import { CardSketch } from './card';

export function TagsSketch() {
    return (
        <CardSketch accent="M-69 -6L-72 39M-47 -10L-50 36M-83 11L-35 4M-85 29L-37 22">
            <g transform="rotate(-9)">
                <path d="M-103 -39H-68L-48 -60H77V18L39 50H-103Z" fill="var(--sketch-graphite)" />
                <path d="M-99 -28H38L87 14 40 59H-99Z" fill="var(--sketch-graphite)" />
                <path d="M-106 -36H35L83 7 36 52H-106Z" fill="#181819" />
                <circle cx="49" cy="7" r="8" />
                <path d="M49 7C132 10 137 -66 96 -54Q74 -47 79 -29" />
                <path d="M-14 -5H21M-14 12H10" opacity=".7" />
            </g>
        </CardSketch>
    );
}
