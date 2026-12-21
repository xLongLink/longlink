import { SketchCards } from './sketch-cards';
import { container, deployment, gauge } from './sketches';

const cards = [
    {
        title: 'A standard Python project',
        description: 'Code and tests in one Git repo.',
        drawing: (
            <g>
                <path d="M-133 -24V-45H-93L-82 -34H-35V33H-133Z" fill="url(#graphite)" />
                <path d="M-124 -17L-120 -57 -58 -51 -61 -16Z" fill="#181818" />
                <path d="M-134 35L-142 -23H-37L-32 35Z" fill="#222" />
                <path d="M-26 7H-6M-6 -60V60" />
                {[-60, -30, 0, 30, 60].map((offsetY) => (
                    <path key={offsetY} d={`M-6 ${offsetY}h17`} />
                ))}
            </g>
        ),
        labels: ['main.py', 'src/', 'tests/', 'migrations/', 'pyproject.toml'],
        accent: 'M-102 -5L-115 6 -101 16M-82 -10L-93 21M-72 -5L-59 6 -71 17'
    },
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
        drawing: (
            <g transform="rotate(-5)">
                <path d="M-103 -61H103V65H-103Z" fill="url(#graphite)" />
                <path d="M-109 -68H97V58H-109Z" fill="#161617" />
                <path d="M-108 -45H97M-97 -56h2m8 0h2m8 0h2" strokeWidth="3" />
                <path d="M-84 -24H-47M-75 -11H-16M-74 2H-33M-84 22H-27M-74 35H-52" opacity=".7" />
                <path d="M29 -16V30M38 18Q67 18 67 -4" strokeWidth="3" />
                <circle cx="29" cy="-23" r="7" />
                <circle cx="29" cy="37" r="7" />
                <circle cx="67" cy="-11" r="7" />
            </g>
        ),
        accent: 'M89 29l12 13 29 -38M123 -20l10 -7M110 -29l3 -11'
    },
    { title: 'Portable by design', description: 'Ship your app as a container.', ...container },
    { title: 'Deploy with 1 click', description: 'LongLink handles hosting and storage.', ...deployment },
    { title: 'Resource-based pricing', description: 'Pay for usage, not seats.', ...gauge }
];

/** Show how LongLink applications are built and operated. */
export function HowItWorks() {
    return (
        <section
            id="how-it-works"
            aria-label="How LongLink works"
            className="mx-auto w-full max-w-[1440px] scroll-mt-12 px-6 py-10"
        >
            <SketchCards cards={cards} />
        </section>
    );
}
