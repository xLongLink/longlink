import { amber, chalk } from '@xlonglink/core/brand';
import { Link, Stack, Text } from '@xlonglink/core/ui';
import { ArrowRight } from 'lucide-react';

import { Page, Section } from '@/components/ui/page';
import { capacityRates } from '@/lib/pricing';
import { SketchCards } from '@/platform/components/sketch-cards';

const resources = [
    {
        title: 'CPU',
        rate: capacityRates.cpu_monthly_price,
        unit: 'vCPU',
        drawing: (
            <g transform="rotate(-8)">
                <rect x="-55" y="-55" width="110" height="110" rx="8" fill="url(#graphite)" />
                <rect x="-38" y="-38" width="76" height="76" rx="4" fill="#191919" />
                {[-42, -28, -14, 0, 14, 28, 42].map((pin) => (
                    <path key={pin} d={`M${pin} -55v-16M${pin} 55v16M-55 ${pin}h-16M55 ${pin}h16`} />
                ))}
            </g>
        ),
        accent: 'M-7 -20L-25 4 -4 19M9 -22L27 -5 13 17'
    },
    {
        title: 'RAM',
        rate: capacityRates.ram_gib_monthly_price,
        unit: 'GiB',
        drawing: (
            <g transform="rotate(-12)">
                <path d="M-114 -39H114V33H-114Z" fill="url(#graphite)" />
                {[-101, -59, -17, 25, 67].map((offsetX) => (
                    <rect key={offsetX} x={offsetX} y="-26" width="34" height="43" rx="3" fill="#191919" />
                ))}
                <path d="M-109 33V45H-20V33M-10 33V45H109V33" />
            </g>
        ),
        accent: 'M-97 61L-16 44M-1 41L110 17'
    },
    {
        title: 'Storage',
        rate: capacityRates.storage_gib_monthly_price,
        unit: 'GiB',
        drawing: (
            <>
                <ellipse cy="-46" rx="69" ry="23" fill="url(#graphite)" />
                <path d="M-69 -46V46C-69 77 69 77 69 46V-46M-69 -15C-69 16 69 16 69 -15M-69 16C-69 47 69 47 69 16" />
                <path d="M-53 -18l14 5M-53 13l14 5M-53 44l14 5" />
            </>
        ),
        accent: 'M40 -13l12 -4M40 18l12 -4M40 49l12 -4'
    }
].map(({ rate, unit, title, drawing, accent }) => ({
    title,
    drawing,
    accent,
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
                        <svg
                            aria-hidden="true"
                            viewBox="0 0 156 90"
                            className="w-32 lg:w-40"
                            fill="none"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            filter="url(#chalk)"
                        >
                            <path d="M4 65C49 107 83 25 48 43S68 104 105 47" stroke={chalk} strokeDasharray="6 7" />
                            <path d="M80 29L150 6 126 65 110 44 100 57 99 37Z" fill="url(#graphite)" stroke={chalk} />
                            <path d="M99 37L150 6 110 44 100 57Z" fill="#171717" stroke={amber} />
                        </svg>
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
