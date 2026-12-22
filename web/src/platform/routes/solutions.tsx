import { Stack } from '@xlonglink/core/ui';

import { BarsSketch } from '@/components/svg/bars';
import { ChevronsSketch } from '@/components/svg/chevrons';
import { DotsSketch } from '@/components/svg/dots';
import { LayersSketch } from '@/components/svg/layers';
import { Page, Section } from '@/components/ui/page';
import { sketchCardClass } from '@/platform/components/sketch-cards';

const loaders = { chevrons: ChevronsSketch, dots: DotsSketch, bars: BarsSketch };

export default function Solutions() {
    return (
        <Page title="Solutions | LongLink" description="New solutions are coming soon to LongLink.">
            <Section>
                <Stack gap={10}>
                    <header className="flex items-center justify-between gap-3">
                        <div>
                            <h1 className="font-handwritten text-5xl leading-none font-bold sm:text-7xl">Solutions</h1>
                            <p className="mt-2 text-white/70">We’re building our first collection of business tools.</p>
                        </div>
                        <div className="w-20 shrink-0 sm:w-44 lg:w-56">
                            <LayersSketch />
                        </div>
                    </header>
                    <div className="grid gap-5 lg:grid-cols-3">
                        {Object.entries(loaders).map(([id, Loader]) => (
                            <div key={id} className={`${sketchCardClass} p-5 sm:p-6 xl:p-8`}>
                                <div className="mx-auto mt-2 mb-8 size-40">
                                    <Loader />
                                </div>
                                <p className="font-handwritten text-4xl">Coming soon</p>
                            </div>
                        ))}
                    </div>
                </Stack>
            </Section>
        </Page>
    );
}
