import { CardSketch } from './card';

export function LayersSketch() {
    return (
        <CardSketch animate accent="M-100 0L0 44 100 0">
            <path d="M-100 30L0 74 100 30 0 -14Z" fill="var(--sketch-graphite)" />
            <path d="M-100 0L0 44 100 0 0 -44Z" fill="#101010" />
            <path d="M-100 -30L0 14 100 -30 0 -74Z" fill="var(--sketch-graphite)" />
        </CardSketch>
    );
}
