import { Box, Grid, Link, Stack } from '@xlonglink/core/ui';
import { ArrowRight, Mail } from 'lucide-react';

import { Foundation } from '@/components/ui/foundation';
import { Page } from '@/components/ui/page';
import { City } from '@/platform/components/city';
import { HowItWorks } from '@/platform/components/how-it-works';
import { TechnologySketches } from '@/platform/components/technology-sketches';

const homeDescription =
    'Build, deploy, and operate business software with TypeScript on Bun or with Python on the open-source LongLink platform.';

/** Renders the public home page. */
export default function Home() {
    return (
        <Page description={homeDescription} title="LongLink | Build and Operate business solutions">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-svh overflow-hidden">
                <City />
            </div>
            <Stack as="main" gap={0}>
                <section className="flex min-h-[calc(100svh-var(--page-top))] items-end pb-6 sm:pb-10">
                    <div className="flex flex-col items-start gap-6 relative max-w-3xl text-left">
                        <h1 className="font-handwritten text-start text-[clamp(2.5rem,12vw,4.5rem)] leading-none font-bold text-white lg:text-[clamp(4.5rem,6vw,6.5rem)]">
                            <span className="text-[#ffb020]">Your</span> business.
                            <br />
                            Defined as code.
                        </h1>
                        <p className="text-xs text-white/80">
                            Currently in testing Beta.{' '}
                            <Link href="https://github.com/xLongLink/longlink" isExternalLink>
                                Star LongLink on GitHub.
                            </Link>
                        </p>
                    </div>
                </section>
                <Foundation />
                <HowItWorks />
                <section className="pt-16 pb-8 sm:py-24">
                    <Box paddingBlock={3}>
                        <div className="flex flex-col items-center gap-6 relative mx-auto w-full max-w-5xl py-32 text-center sm:py-40">
                            <TechnologySketches />
                            <Stack gap={2} align="center">
                                <h2 className="font-handwritten text-4xl leading-none font-bold text-balance sm:text-5xl">
                                    Made in Switzerland
                                </h2>
                                <p className="text-muted-foreground text-balance">Using open-source technologies</p>
                            </Stack>
                            <Grid columns={{ md: 2 }} gap={3}>
                                <Link variant="outline" fullWidth href="mailto:info@longlink.dev">
                                    Contact Us
                                    <Mail aria-hidden="true" size={16} />
                                </Link>
                                <Link variant="primary" fullWidth href="/login/">
                                    Get Started
                                    <ArrowRight aria-hidden="true" size={16} />
                                </Link>
                            </Grid>
                        </div>
                    </Box>
                </section>
            </Stack>
        </Page>
    );
}
