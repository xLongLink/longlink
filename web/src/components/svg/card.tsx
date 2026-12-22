import { amber, chalk } from '@xlonglink/core/brand';
import type { ReactNode } from 'react';

import { useTexture } from './use-texture';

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
    const texture = useTexture();
    if (embedded)
        return (
            <>
                {children}
                <path d={accent} stroke={amber} strokeWidth="4" />
            </>
        );
    return (
        <svg
            aria-hidden="true"
            viewBox="-160 -92 320 184"
            className="size-full"
            stroke={chalk}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
        >
            {texture.defs}
            <g style={texture.style} filter={texture.filter}>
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
            </g>
            {labels?.map((label, index) => (
                <text key={label} x="21" y={index * 30 - 55} stroke="none" fill={chalk} className="font-mono text-base">
                    {label}
                </text>
            ))}
        </svg>
    );
}
