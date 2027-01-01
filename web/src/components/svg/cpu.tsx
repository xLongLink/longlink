import { CardSketch } from '@/components/svg/card';

export function CpuSketch(props: { animate?: boolean }) {
    return (
        <CardSketch {...props} accent="M-7 -20L-25 4 -4 19M9 -22L27 -5 13 17">
            <g transform="rotate(-8)">
                <rect x="-55" y="-55" width="110" height="110" rx="8" fill="var(--sketch-graphite)" />
                <rect x="-38" y="-38" width="76" height="76" rx="4" fill="#191919" />
                {[-42, -28, -14, 0, 14, 28, 42].map((pin) => (
                    <path key={pin} d={`M${pin} -55v-16M${pin} 55v16M-55 ${pin}h-16M55 ${pin}h16`} />
                ))}
            </g>
        </CardSketch>
    );
}
