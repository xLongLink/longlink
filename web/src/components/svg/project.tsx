import { CardSketch } from '@/components/svg/card';

export function ProjectSketch(props: { animate?: boolean }) {
    return (
        <CardSketch
            {...props}
            accent="M-102 -5L-115 6 -101 16M-82 -10L-93 21M-72 -5L-59 6 -71 17"
            labels={['main.ts', 'src/', 'tests/', 'migrations/', 'package.json']}
        >
            <g>
                <path d="M-133 -24V-45H-93L-82 -34H-35V33H-133Z" fill="var(--sketch-graphite)" />
                <path d="M-124 -17L-120 -57 -58 -51 -61 -16Z" fill="#181818" />
                <path d="M-134 35L-142 -23H-37L-32 35Z" fill="#222" />
                <path d="M-26 7H-6M-6 -60V60" />
                {[-60, -30, 0, 30, 60].map((offsetY) => (
                    <path key={offsetY} d={`M-6 ${offsetY}h17`} />
                ))}
            </g>
        </CardSketch>
    );
}
