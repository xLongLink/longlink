import type { ComponentType, ReactNode } from 'react';
type SketchCard = { title: string; description: ReactNode; Sketch: ComponentType<{ animate?: boolean }> };
export const sketchCardClass = 'rounded-2xl border border-white/10 bg-radial-[at_50%_25%] from-[#1c1c1d] to-[#0e0e0f]';

export function SketchCards({ cards }: { cards: SketchCard[] }) {
    return (
        <div className="mx-auto grid w-full max-w-xl auto-rows-fr gap-5 lg:max-w-none lg:grid-cols-6">
            {cards.map(({ title, description, Sketch }) => (
                <div
                    key={title}
                    className={`${sketchCardClass} flex flex-col p-5 sm:p-6 lg:col-span-2 lg:nth-4:col-start-2 xl:p-8`}
                >
                    <div className="mx-auto mb-10 mt-2 h-40 w-full">
                        <Sketch animate />
                    </div>
                    <h2 className="mt-auto text-xl font-semibold tracking-tight sm:text-2xl">{title}</h2>
                    <p className="mt-3 text-sm leading-relaxed text-white/70 sm:text-base lg:text-sm xl:text-base">
                        {description}
                    </p>
                </div>
            ))}
        </div>
    );
}
