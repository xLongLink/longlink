import { amber, chalk } from '@xlonglink/core/brand';
import { Stack } from '@xlonglink/core/ui';

import { Page, Section } from '@/components/ui/page';
import { Sketch, sketchCardClass, SketchDefs } from '@/platform/components/sketch-cards';

const loaders = [
    {
        id: 'chevrons',
        icon: [-32, 0, 32].map((x, index) => (
            <path
                key={x}
                d={`M${x - 6} -12l12 12-12 12`}
                stroke={x === 0 ? amber : chalk}
                strokeWidth="7"
                strokeLinejoin="round"
                className="motion-safe:animate-pulse"
                style={{ animationDelay: `${index * 300 - 2000}ms` }}
            />
        ))
    },
    {
        id: 'dots',
        icon: [-32, 0, 32].map((x, index) => (
            <circle
                key={x}
                cx={x}
                cy="4"
                r="8"
                fill={x === 0 ? amber : chalk}
                className="[transform-box:fill-box] motion-safe:animate-bounce"
                style={{ animationDelay: `${index * 150 - 1000}ms` }}
            />
        ))
    },
    {
        id: 'bars',
        icon: [14, 26, 38, 26, 14].map((height, index) => (
            <path
                key={index}
                d={`M${index * 19 - 38} ${-height}v${height * 2}`}
                stroke={index === 2 ? amber : chalk}
                strokeWidth="8"
                className="motion-safe:animate-pulse"
                style={{ animationDelay: `${index * 200 - 2000}ms` }}
            />
        ))
    }
];

export default function Solutions() {
    return (
        <Page title="Solutions | LongLink" description="New solutions are coming soon to LongLink.">
            <Section>
                <Stack gap={10}>
                    <SketchDefs />
                    <header className="flex items-center justify-between gap-3">
                        <div>
                            <h1 className="font-handwritten text-5xl leading-none font-bold sm:text-7xl">Solutions</h1>
                            <p className="mt-2 text-white/70">We’re building our first collection of business tools.</p>
                        </div>
                        <div className="w-20 shrink-0 sm:w-44 lg:w-56">
                            <Sketch
                                drawing={
                                    <>
                                        <path d="M-100 30L0 74 100 30 0 -14Z" fill="url(#graphite)" />
                                        <path d="M-100 0L0 44 100 0 0 -44Z" fill="#101010" />
                                        <path d="M-100 -30L0 14 100 -30 0 -74Z" fill="url(#graphite)" />
                                    </>
                                }
                                accent="M-100 0L0 44 100 0"
                                animate
                            />
                        </div>
                    </header>
                    <div className="grid gap-5 lg:grid-cols-3">
                        {loaders.map(({ id, icon }) => (
                            <div key={id} className={`${sketchCardClass} p-5 sm:p-6 xl:p-8`}>
                                <svg
                                    aria-hidden="true"
                                    viewBox="-80 -80 160 160"
                                    className="mx-auto mt-2 mb-8 size-40"
                                    fill="none"
                                    strokeLinecap="round"
                                >
                                    <g filter="url(#chalk)">{icon}</g>
                                </svg>
                                <p className="font-handwritten text-4xl">Coming soon</p>
                            </div>
                        ))}
                    </div>
                </Stack>
            </Section>
        </Page>
    );
}
