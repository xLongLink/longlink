import { CardSketch } from '@/components/svg/card';

export function InviteSketch() {
    return (
        <CardSketch accent="M51 -38L119 -66 94 -3 78 -25 67 -12 68 -30ZM68 -30L112 -62 78 -25M52 -17L38 -9M47 -29L28 -24">
            <g transform="translate(-18 4) rotate(-7)">
                <path d="M-85 -14L-1 -78 85 -14V61H-85Z" fill="var(--sketch-graphite)" />
                <path d="M-66 23L-61 -52 65 -49 62 27Z" fill="#181819" />
                <path d="M-41 -32H9M-41 -17H37M-41 -3H18" opacity=".75" />
                <path d="M-85 -14L0 29 85 -14V61H-85Z" fill="#212122" />
                <path d="M-85 61L-17 21M18 21L85 61" />
            </g>
        </CardSketch>
    );
}
