import { CardSketch } from '@/components/svg/card';

export function RamSketch(props: { animate?: boolean }) {
    return (
        <CardSketch {...props} accent="M-97 61L-16 44M-1 41L110 17">
            <g transform="rotate(-12)">
                <path d="M-114 -39H114V33H-114Z" fill="var(--sketch-graphite)" />
                {[-101, -59, -17, 25, 67].map((offsetX) => (
                    <rect key={offsetX} x={offsetX} y="-26" width="34" height="43" rx="3" fill="#191919" />
                ))}
                <path d="M-109 33V45H-20V33M-10 33V45H109V33" />
            </g>
        </CardSketch>
    );
}
