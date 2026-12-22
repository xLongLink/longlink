import { Box, Grid, Link, Stack } from '@xlonglink/core/ui';
import { ArrowRight, Mail } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { BunSketch } from '@/components/svg/bun';
import { City } from '@/components/svg/city';
import { ContainerSketch } from '@/components/svg/container';
import { DeploymentSketch } from '@/components/svg/deployment';
import { DockerSketch } from '@/components/svg/docker';
import { GaugeSketch } from '@/components/svg/gauge';
import { KubernetesSketch } from '@/components/svg/kubernetes';
import { LicenseSketch } from '@/components/svg/license';
import { PostgreSQLSketch } from '@/components/svg/postgresql';
import { ProjectSketch } from '@/components/svg/project';
import { Pyramid } from '@/components/svg/pyramid';
import { PythonSketch } from '@/components/svg/python';
import { ReactSketch } from '@/components/svg/react';
import { SwissFlag } from '@/components/svg/swiss-flag';
import { TailwindSketch } from '@/components/svg/tailwind';
import { TypeScriptSketch } from '@/components/svg/typescript';
import { Page, Section } from '@/components/ui/page';
import { industries, sharedUseCases } from '@/lib/industries';
import { SketchCards } from '@/platform/components/sketch-cards';

const homeDescription =
    'Build, deploy, and operate business software with TypeScript on Bun or with Python on the open-source LongLink platform.';

const industryNames = [...new Set(industries.flatMap((industry) => industry.name.split(' & ')))];

const allUseCases = [...industries.flatMap((industry) => industry.useCases), ...sharedUseCases];

const copies = [0, 1, 2];

const howItWorksCards = [
    { title: 'A standard Bun project', description: 'Code and tests in one Git repo.', Sketch: ProjectSketch },
    {
        title: 'Open source from the start',
        description: (
            <>
                Apache 2.0 license on{' '}
                <a className="text-white underline underline-offset-4" href="https://github.com/xLongLink/longlink">
                    GitHub
                </a>
                .
            </>
        ),
        Sketch: LicenseSketch
    },
    { title: 'Portable by design', description: 'Ship your app as a container.', Sketch: ContainerSketch },
    { title: 'Deploy with 1 click', description: 'LongLink handles hosting and storage.', Sketch: DeploymentSketch },
    { title: 'Resource-based pricing', description: 'Pay for usage, not seats.', Sketch: GaugeSketch }
];

/** Renders the public home page. */
export default function Home() {
    const sectionRef = useFoundationMotion();

    return (
        <Page description={homeDescription} title="LongLink | Build and Operate business solutions">
            <section className="relative flex min-h-svh items-end overflow-hidden p-6 pt-20 sm:p-10 sm:pt-24">
                <City />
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
            <section
                ref={sectionRef}
                aria-labelledby="foundation-heading"
                className="foundation overflow-hidden py-20 font-sans sm:py-32"
                data-paused="true"
                tabIndex={0}
            >
                <Stack gap={10}>
                    <MovingRow items={industryNames} label="Industries" />
                    <Section>
                        <div
                            id="your-company"
                            className="grid scroll-mt-16 items-center gap-10 py-4 lg:grid-cols-[1fr_1.35fr] lg:gap-16 lg:py-10"
                        >
                            <div className="text-center lg:text-left">
                                <h2
                                    id="foundation-heading"
                                    className="font-handwritten text-5xl leading-none font-bold sm:text-6xl lg:text-[clamp(4rem,6vw,5.25rem)]"
                                >
                                    Software,
                                    <br />
                                    layer by layer.
                                </h2>
                                <p className="mx-auto mt-4 max-w-[36ch] text-lg leading-snug text-balance text-white/70 sm:text-xl lg:mx-0 lg:mt-6 xl:text-2xl">
                                    From general functionality to industry requirements and local regulations. The final
                                    layer is{' '}
                                    <span className="font-handwritten text-[1.3em] leading-none font-bold text-[#ffb020]">
                                        yours
                                    </span>{' '}
                                    to define.
                                </p>
                            </div>
                            <Pyramid />
                        </div>
                    </Section>
                    <MovingRow items={allUseCases} label="Use cases" reverse />
                </Stack>
            </section>
            <Section>
                <section id="how-it-works" aria-label="How LongLink works" className="scroll-mt-12 py-10">
                    <SketchCards cards={howItWorksCards} />
                </section>
                <section className="pt-16 pb-8 sm:py-24">
                    <Box paddingBlock={3}>
                        <div className="flex flex-col items-center gap-6 relative mx-auto w-full max-w-5xl py-32 text-center sm:py-40">
                            <div className="absolute size-10 motion-safe:technology-float sm:size-14 top-6 left-2 sm:top-16 sm:left-10">
                                <PythonSketch />
                            </div>
                            <div className="absolute size-10 motion-safe:technology-float sm:size-14 top-6 right-2 sm:top-10 sm:right-16">
                                <BunSketch />
                            </div>
                            <div className="absolute size-10 motion-safe:technology-float sm:size-14 bottom-6 left-2 sm:bottom-12 sm:left-20">
                                <ReactSketch />
                            </div>
                            <div className="absolute size-10 motion-safe:technology-float sm:size-14 right-2 bottom-6 sm:right-10 sm:bottom-16">
                                <PostgreSQLSketch />
                            </div>
                            <div className="absolute size-10 motion-safe:technology-float sm:size-14 top-6 left-1/3 sm:top-0 sm:left-1/4">
                                <DockerSketch />
                            </div>
                            <div className="absolute size-10 motion-safe:technology-float sm:size-14 top-6 right-1/3 sm:top-0 sm:right-1/4">
                                <KubernetesSketch />
                            </div>
                            <div className="absolute size-10 motion-safe:technology-float sm:size-14 bottom-6 left-1/3 sm:bottom-0 sm:left-1/3">
                                <TypeScriptSketch />
                            </div>
                            <div className="absolute size-10 motion-safe:technology-float sm:size-14 right-1/3 bottom-6 sm:right-1/4 sm:bottom-0">
                                <TailwindSketch />
                            </div>
                            <SwissFlag />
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
            </Section>
        </Page>
    );
}

/** Repeats a text row for seamless movement without repeating accessible content. */
function MovingRow({ items, label, reverse = false }: { items: readonly string[]; label: string; reverse?: boolean }) {
    const trackRef = useRef<HTMLDivElement>(null);

    // Keep the drift slow regardless of the number or length of labels.
    useEffect(() => {
        const track = trackRef.current;

        if (!track) return;

        const updateDuration = () => {
            track.style.setProperty('--foundation-drift-duration', `${track.scrollWidth / copies.length / 18}s`);
        };

        updateDuration();
        const observer = new ResizeObserver(updateDuration);
        observer.observe(track);

        return () => observer.disconnect();
    }, []);

    return (
        <div className="flex flex-col overflow-hidden mask-x-from-80% mask-x-to-100% motion-reduce:overflow-x-auto">
            <div className={reverse ? 'foundation-scroll-reverse' : 'foundation-scroll'}>
                <div
                    ref={trackRef}
                    className={`flex ${reverse ? 'foundation-track foundation-track-reverse' : 'foundation-track'}`}
                >
                    {copies.map((copy) => (
                        <ul
                            key={copy}
                            aria-label={copy === 0 ? label : undefined}
                            aria-hidden={copy !== 0 || undefined}
                            className={`flex min-w-screen shrink-0 items-center justify-around gap-10 px-5 ${copy === 0 ? '' : 'motion-reduce:hidden'}`}
                        >
                            {items.map((item) => (
                                <li key={item} className="shrink-0 text-xl whitespace-nowrap text-white/60 sm:text-3xl">
                                    {item}
                                </li>
                            ))}
                        </ul>
                    ))}
                </div>
            </div>
        </div>
    );
}

function useFoundationMotion() {
    const sectionRef = useRef<HTMLElement>(null);

    // Add scroll movement only while the section is visible and motion is enabled.
    useEffect(() => {
        const section = sectionRef.current;

        if (!section) return;

        let visible = false;
        let frame = 0;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

        const update = () => {
            frame = 0;

            if (!visible) return;

            const bounds = section.getBoundingClientRect();

            const progress = Math.min(
                1,
                Math.max(0, (window.innerHeight - bounds.top) / (window.innerHeight + bounds.height))
            );

            const offset = reducedMotion.matches ? 0 : (0.5 - progress) * window.innerWidth * 0.35;
            section.style.setProperty('--foundation-scroll', `${offset}px`);
        };

        const schedule = () => {
            if (visible && !frame) frame = window.requestAnimationFrame(update);
        };

        const observer = observeVisibility(section, (inView) => {
            visible = inView;
            schedule();
        });

        const unsubscribe = observeMotion(reducedMotion, schedule);
        return () => {
            observer.disconnect();
            window.cancelAnimationFrame(frame);
            unsubscribe();
        };
    }, []);

    return sectionRef;
}

function observeVisibility(section: HTMLElement, onChange: (visible: boolean) => void) {
    const observer = new IntersectionObserver(([entry]) => {
        section.dataset.paused = String(!entry.isIntersecting);
        onChange(entry.isIntersecting);
    });
    observer.observe(section);
    return observer;
}

function observeMotion(reducedMotion: MediaQueryList, schedule: () => void) {
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    reducedMotion.addEventListener('change', schedule);

    return () => {
        window.removeEventListener('scroll', schedule);
        window.removeEventListener('resize', schedule);
        reducedMotion.removeEventListener('change', schedule);
    };
}
