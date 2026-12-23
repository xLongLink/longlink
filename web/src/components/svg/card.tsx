import { amber, chalk } from '@xlonglink/core/brand';
import { Sketch } from '@xlonglink/core/brand/drawing';
import type { ReactNode } from 'react';

export function CardSketch({
    children,
    accent,
    labels,
    animate = false,
    embedded = false
}: {
    children: ReactNode;
    accent: string;
    labels?: string[];
    animate?: boolean;
    embedded?: boolean;
}) {
    if (embedded)
        return (
            <>
                {children}
                <path d={accent} stroke={amber} strokeWidth="4" />
            </>
        );
    return (
        <Sketch
            texture="graphite"
            aria-hidden="true"
            viewBox="-160 -92 320 184"
            className="size-full"
            color={chalk}
            strokeWidth="2"
            overlay={labels?.map((label, index) => (
                <text key={label} x="21" y={index * 30 - 55} stroke="none" fill={chalk} className="font-mono text-base">
                    {label}
                </text>
            ))}
        >
            <g opacity=".23" transform="translate(-2 1.5) rotate(-1)">
                {children}
            </g>
            {children}
            <path
                d={accent}
                stroke={amber}
                strokeWidth="4"
                pathLength="1"
                className={animate ? 'motion-safe:draw-accent' : undefined}
            />
        </Sketch>
    );
}
