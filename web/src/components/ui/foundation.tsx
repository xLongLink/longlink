import { Stack } from '@xlonglink/core/ui';
import { useEffect, useRef } from 'react';

import { Section } from '@/components/ui/page';
import { industries, sharedUseCases } from '@/lib/industries';
import { Pyramid } from '@/platform/components/pyramid';

const industryNames = [...new Set(industries.flatMap((industry) => industry.name.split(' & ')))];

const allUseCases = [...industries.flatMap((industry) => industry.useCases), ...sharedUseCases];

const copies = [0, 1, 2];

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

/** Connects industries and use cases around one extensible Platform foundation. */
export function Foundation() {
    const sectionRef = useFoundationMotion();
    return (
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
