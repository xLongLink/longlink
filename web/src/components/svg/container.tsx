import { graphite } from '@xlonglink/core/brand';

import { CardSketch } from '@/components/svg/card';

export function ContainerSketch(props: { animate?: boolean; embedded?: boolean }) {
    return (
        <CardSketch {...props} accent="M57 28H96M81 12L98 28 82 44">
            <path d="M-111 -34L21 -65 98 -39 -39 -5Z" fill="var(--sketch-graphite)" />
            <path d="M-111 -34L-39 -5V75L-111 45Z" fill="#181819" />
            <path d="M-39 -5L98 -39V41L-39 75Z" fill={graphite} />
            <path d="M-105 -24L-45 0V65L-105 40Z M-75 -12V52M-92 -15V41M-58 -1V54M-98 16L-86 21M-64 30L-52 35" />
            {Array.from({ length: 10 }, (_value, index) => (
                <path
                    key={index}
                    transform={`translate(${index * 13 - 31} ${3 - index * 3.2})`}
                    d="M0 0V62L4 61V-1Z"
                    fill="var(--sketch-graphite)"
                />
            ))}
            <circle cx="77" cy="28" r="32" fill="#141415" />
        </CardSketch>
    );
}
