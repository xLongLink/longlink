import { Link, Stack, Text } from '@xlonglink/core/ui';
import { ArrowRight } from 'lucide-react';

import { CpuSketch } from '@/components/svg/cpu';
import { DiskSketch } from '@/components/svg/disk';
import { PaperPlane } from '@/components/svg/paper-plane';
import { RamSketch } from '@/components/svg/ram';
import { Page, Section } from '@/components/ui/page';
import { capacityRates } from '@/lib/pricing';
import { SketchCards } from '@/platform/components/sketch-cards';

const resources = [
    { title: 'CPU', rate: capacityRates.cpu_monthly_price, unit: 'vCPU', Sketch: CpuSketch },
    { title: 'RAM', rate: capacityRates.ram_gib_monthly_price, unit: 'GiB', Sketch: RamSketch },
    { title: 'Storage', rate: capacityRates.storage_gib_monthly_price, unit: 'GiB', Sketch: DiskSketch }
].map(({ rate, unit, title, Sketch }) => ({
    title,
    Sketch,
    description: (
        <>
            <span className="mr-1 text-2xl font-semibold tracking-tight text-white">CHF {rate / 100}</span>{' '}
            <span className="inline-block">per {unit} / month</span>
        </>
    )
}));

/** Publishes monthly organization capacity pricing. */
export default function Pricing() {
    return (
        <Page description="Monthly CPU, RAM, and storage capacity pricing for LongLink." title="Pricing | LongLink">
            <Section>
                <Stack gap={10}>
                    <Stack gap={2} align="center">
                        <h1 className="font-handwritten text-6xl leading-none font-bold sm:text-7xl">Pricing</h1>
                        <Text as="p" tone="muted">
                            Billed per organization
                        </Text>
                    </Stack>
                    <SketchCards cards={resources} />
                    <section className="flex flex-col items-center gap-5 text-center sm:py-4 lg:flex-row lg:text-left">
                        <PaperPlane />
                        <div>
                            <h2 className="font-handwritten text-4xl leading-tight font-bold text-balance sm:text-5xl">
                                Need help estimating costs?
                            </h2>
                            <a
                                href="mailto:info@longlink.dev"
                                className="mt-2 inline-block text-lg text-(--longlink-amber) underline-offset-4 hover:underline"
                            >
                                info@longlink.dev
                            </a>
                        </div>
                        <div className="w-40 lg:ml-auto">
                            <Link variant="primary" size="lg" fullWidth href="/login/">
                                Get Started
                                <ArrowRight aria-hidden="true" size={16} />
                            </Link>
                        </div>
                    </section>
                </Stack>
            </Section>
        </Page>
    );
}
