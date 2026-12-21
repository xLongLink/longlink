import type { ReactNode } from 'react';
import { amber, chalk } from '@xlonglink/core/brand';
import { ChalkFilter, GraphitePattern } from '@xlonglink/core/brand/drawing';

interface SketchProps {
    drawing: ReactNode;
    accent: string;
    labels?: string[];
}
type SketchCard = SketchProps & { title: string; description: ReactNode };

export function SketchDefs() {
    return (
        <svg aria-hidden="true" className="absolute size-0">
            <defs>
                <GraphitePattern id="graphite" />
                <ChalkFilter id="chalk" type="turbulence" baseFrequency={0.12} scale={3.5} />
            </defs>
        </svg>
    );
}

export function Sketch({ drawing, accent, labels, animate = false }: SketchProps & { animate?: boolean }) {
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
            <g filter="url(#chalk)">
                <g opacity=".23" transform="translate(-2 1.5) rotate(-1)">
                    {drawing}
                </g>
                {drawing}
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

export const sketchCardClass = 'rounded-2xl border border-white/10 bg-radial-[at_50%_25%] from-[#1c1c1d] to-[#0e0e0f]';

export function SketchCards({ cards }: { cards: SketchCard[] }) {
    return (
        <>
            <SketchDefs />
            <div className="mx-auto grid w-full max-w-xl auto-rows-fr gap-5 lg:max-w-none lg:grid-cols-6">
                {cards.map(({ title, description, drawing, accent, labels }) => (
                    <div
                        key={title}
                        className={`${sketchCardClass} flex flex-col p-5 sm:p-6 lg:col-span-2 lg:nth-4:col-start-2 xl:p-8`}
                    >
                        <div className="mx-auto mb-10 mt-2 h-40 w-full">
                            <Sketch drawing={drawing} accent={accent} labels={labels} animate />
                        </div>
                        <h2 className="mt-auto text-xl font-semibold tracking-tight sm:text-2xl">{title}</h2>
                        <p className="mt-3 text-sm leading-relaxed text-white/70 sm:text-base lg:text-sm xl:text-base">
                            {description}
                        </p>
                    </div>
                ))}
            </div>
        </>
    );
}
