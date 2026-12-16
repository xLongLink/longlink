import { Page } from '@/components/ui/page';
import { ArrowRight, Mail } from 'lucide-react';
import { City } from '@/platform/components/city';
import { Foundation } from '@/components/ui/foundation';
import { Link } from '@/components/longlink/action/link';
import { Grid } from '@/components/longlink/layout/grid';
import { Stack } from '@/components/longlink/layout/stack';
import { HowItWorks } from '@/platform/components/how-it-works';
import { TechnologySketches } from '@/platform/components/technology-sketches';

const homeDescription =
    'LongLink is the open-source foundation for building, deploying, and operating dedicated business software in Python.';

/** Renders the public home page. */
export default function Home() {
    return (
        <Page description={homeDescription} title="LongLink | Build and Operate business solutions">
            <Stack as="main" gap={0}>
                <section className="relative flex min-h-svh items-end overflow-hidden bg-black p-6 pt-20 sm:p-10 sm:pt-24">
                    <City />
                    <Stack className="relative max-w-3xl text-left" gap={6} align="start">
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
                    </Stack>
                </section>
                <Foundation />
                <HowItWorks />
                <section className="pt-16 pb-8 sm:py-24">
                    <div className="px-6 py-3">
                        <Stack
                            className="relative mx-auto w-full max-w-[1000px] py-32 text-center sm:py-40"
                            gap={6}
                            align="center"
                        >
                            <TechnologySketches />
                            <Stack gap={2} align="center">
                                <h2 className="font-handwritten text-4xl leading-none font-bold text-balance sm:text-5xl">
                                    Made in Switzerland
                                </h2>
                                <p className="text-muted-foreground text-balance">Using open-source technologies</p>
                            </Stack>
                            <Grid columns={2} gap={3}>
                                <Link variant="outline" fullWidth href="mailto:info@longlink.dev">
                                    Contact Us
                                    <Mail aria-hidden="true" size={16} />
                                </Link>
                                <Link variant="primary" fullWidth href="/login/">
                                    Get Started
                                    <ArrowRight aria-hidden="true" size={16} />
                                </Link>
                            </Grid>
                        </Stack>
                    </div>
                </section>
            </Stack>
        </Page>
    );
}
