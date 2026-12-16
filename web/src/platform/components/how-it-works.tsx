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
                {[-60, -30, 0, 30, 60].map((y) => (
                    <path key={y} d={`M-6 ${y}h17`} />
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
    {
        title: 'Portable by design',
        description: 'Ship your app as a container.',
        drawing: (
            <>
                <path d="M-111 -34L21 -65 98 -39 -39 -5Z" fill="url(#graphite)" />
                <path d="M-111 -34L-39 -5V75L-111 45Z" fill="#181819" />
                <path d="M-39 -5L98 -39V41L-39 75Z" fill="#202021" />
                <path d="M-105 -24L-45 0V65L-105 40Z M-75 -12V52M-92 -15V41M-58 -1V54M-98 16L-86 21M-64 30L-52 35" />
                {Array.from({ length: 10 }, (_, i) => (
                    <path
                        key={i}
                        transform={`translate(${i * 13 - 31} ${3 - i * 3.2})`}
                        d="M0 0V62L4 61V-1Z"
                        fill="url(#graphite)"
                    />
                ))}
                <circle cx="77" cy="28" r="32" fill="#141415" />
            </>
        ),
        accent: 'M57 28H96M81 12L98 28 82 44'
    },
    {
        title: 'Deploy with 1 click',
        description: 'LongLink handles hosting and storage.',
        drawing: (
            <>
                {[28, -5, -38].map((y) => (
                    <g key={y} transform={`translate(-16 ${y})`}>
                        <path d="M-85 -3L-8 -34 85 -12 11 21Z" fill="#242425" />
                        <path d="M-85 -3L11 21V45L-85 20Z" fill="#151516" />
                        <path d="M11 21L85 -12V12L11 45Z" fill="url(#graphite)" />
                        <path d="M-74 9L-70 10M-62 12L-59 13M-30 20L-2 27" strokeWidth="3" />
                    </g>
                ))}
                <path d="M46 10V-5C46 -38 88 -38 88 -5V10" stroke="#131314" strokeWidth="12" />
                <path d="M46 10V-5C46 -38 88 -38 88 -5V10" strokeWidth="4" />
                <path d="M35 7L99 5 101 58 36 61Z" fill="#181819" />
            </>
        ),
        accent: 'M67 34C54 34 55 17 67 17S79 34 67 34L68 46'
    },
    {
        title: 'Resource-based pricing',
        description: 'Pay for usage, not seats.',
        drawing: (
            <>
                <path d="M-95 45C-110 -102 109 -103 95 45Z" fill="url(#graphite)" />
                <path d="M-84 43C-99 -86 97 -87 84 43Z" fill="#151516" />
                <path d="M-96 45L-86 54H85L95 45M-112 55L104 54M-62 62H42" opacity=".6" />
                {Array.from({ length: 21 }, (_, i) => (
                    <path key={i} transform={`rotate(${i * 9 - 90} 0 32)`} d={i % 5 ? 'M0 -41V-35' : 'M0 -41V-27'} />
                ))}
                <circle cy="32" r="8" fill="url(#graphite)" />
            </>
        ),
        accent: 'M5 26L42 -17 8 30M48 -36Q66 -27 73 -7'
    }
];

/** Show how LongLink applications are built and operated. */
export function HowItWorks() {
    return (
        <section
            id="how-it-works"
            aria-label="How LongLink works"
            className="mx-auto w-full max-w-[1440px] scroll-mt-12 px-6 py-10"
        >
            <svg aria-hidden="true" className="absolute size-0">
                <defs>
                    <pattern
                        id="graphite"
                        width="12"
                        height="64"
                        patternUnits="userSpaceOnUse"
                        patternTransform="rotate(36)"
                    >
                        <rect width="12" height="64" fill="#202021" />
                        <path
                            d="M1 0Q3 26 1 64M6 0L5 41 6 64M10 12V54"
                            stroke="#f5efdd"
                            strokeOpacity=".4"
                            strokeWidth="1.5"
                        />
                    </pattern>
                    <filter id="chalk">
                        <feTurbulence baseFrequency=".12" numOctaves="3" result="grain" />
                        <feDisplacementMap
                            in="SourceGraphic"
                            in2="grain"
                            scale="3.5"
                            xChannelSelector="R"
                            yChannelSelector="G"
                        />
                    </filter>
                </defs>
            </svg>
            <div className="mx-auto grid max-w-xl auto-rows-fr gap-5 lg:max-w-none lg:grid-cols-6">
                {cards.map(({ title, description, drawing, accent, labels }) => (
                    <div
                        key={title}
                        className="flex flex-col rounded-2xl border border-white/10 bg-radial-[at_50%_25%] from-[#1c1c1d] to-[#0e0e0f] p-5 sm:p-6 lg:col-span-2 lg:nth-4:col-start-2 xl:p-8"
                    >
                        <svg
                            aria-hidden="true"
                            viewBox="-160 -92 320 184"
                            className="mx-auto mb-10 mt-2 h-40 w-full"
                            stroke="#f5efdd"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            fill="none"
                        >
                            <g filter="url(#chalk)">
                                <g opacity=".23" transform="translate(-2 1.5) rotate(-1)">
                                    {drawing}
                                </g>
                                {drawing}
                                <path
                                    d={accent}
                                    stroke="#ffb020"
                                    strokeWidth="4"
                                    pathLength="1"
                                    className="motion-safe:draw-accent"
                                />
                            </g>
                            {labels?.map((label, i) => (
                                <text
                                    key={label}
                                    x="21"
                                    y={i * 30 - 55}
                                    stroke="none"
                                    fill="#f5efdd"
                                    className="font-mono text-base"
                                >
                                    {label}
                                </text>
                            ))}
                        </svg>
                        <h2 className="mt-auto text-xl font-semibold tracking-tight sm:text-2xl">{title}</h2>
                        <p className="mt-3 text-sm leading-relaxed text-white/70 sm:text-base lg:text-sm xl:text-base">
                            {description}
                        </p>
                    </div>
                ))}
            </div>
        </section>
    );
}
