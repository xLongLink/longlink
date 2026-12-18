import type { ReactNode } from 'react';
import { ChalkFilter, GraphitePattern } from '@xlonglink/core/react';

type SketchCard = { title: string; description: ReactNode; drawing: ReactNode; accent: string; labels?: string[] };

export function SketchCards({ cards }: { cards: SketchCard[] }) {
    return (
        <>
            <svg aria-hidden="true" className="absolute size-0">
                <defs>
                    <GraphitePattern id="graphite" />
                    <ChalkFilter id="chalk" type="turbulence" baseFrequency={0.12} scale={3.5} />
                </defs>
            </svg>
            <div className="mx-auto grid w-full max-w-xl auto-rows-fr gap-5 lg:max-w-none lg:grid-cols-6">
                {cards.map(({ title, description, drawing, accent, labels }) => (
                    <div
                        key={title}
                        className="flex flex-col rounded-2xl border border-white/10 bg-radial-[at_50%_25%] from-[#1c1c1d] to-[#0e0e0f] p-5 sm:p-6 lg:col-span-2 lg:nth-4:col-start-2 xl:p-8"
                    >
                        <svg
                            aria-hidden="true"
                            viewBox="-160 -92 320 184"
                            className="mx-auto mb-10 mt-2 h-40 w-full"
                            stroke="#f5efdd"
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
                                    stroke="#ffb020"
                                    strokeWidth="4"
                                    pathLength="1"
                                    className="motion-safe:draw-accent"
                                />
                            </g>
                            {labels?.map((label, i) => (
                                <text
                                    key={label}
                                    x="21"
                                    y={i * 30 - 55}
                                    stroke="none"
                                    fill="#f5efdd"
                                    className="font-mono text-base"
                                >
                                    {label}
                                </text>
                            ))}
                        </svg>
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
