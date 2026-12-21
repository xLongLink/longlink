const technologies = [
    {
        name: 'Python',
        position: 'top-6 left-2 sm:top-16 sm:left-10',
        outline:
            'M34 29V21Q34 8 60 8T85 23V44Q85 57 71 57H46Q29 57 29 76V85H22Q8 85 8 60T23 35H56M86 91V99Q86 112 60 112T35 97V76Q35 63 49 63H74Q91 63 91 44V35H98Q112 35 112 60T97 85H64',
        accent: 'M46 21h2M72 99h2'
    },
    {
        name: 'Bun',
        position: 'top-6 right-2 sm:top-10 sm:right-16',
        outline:
            'M60 12C57 26 8 29 8 66C8 118 112 118 112 66C112 31 73 27 60 12ZM54 25Q38 34 35 45M60 26Q53 34 53 44M67 26Q78 34 80 44M39 63a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M73 63a4 4 0 1 0 8 0a4 4 0 1 0 -8 0',
        accent: 'M53 70H67Q60 87 53 70ZM31 73H39M81 73H89'
    },
    {
        name: 'React',
        position: 'bottom-6 left-2 sm:bottom-12 sm:left-20',
        outline:
            'M6 60a54 20 0 1 0 108 0a54 20 0 1 0 -108 0M33 13a54 20 60 1 0 54 94a54 20 60 1 0 -54 -94M87 13a54 20 120 1 0 -54 94a54 20 120 1 0 54 -94',
        accent: 'M53 60a7 7 0 1 0 14 0a7 7 0 1 0 -14 0'
    },
    {
        name: 'PostgreSQL',
        position: 'right-2 bottom-6 sm:right-10 sm:bottom-16',
        outline:
            'M42 15C-12 -7 9 65 22 83Q26 89 42 68M69 13C119 -3 118 38 96 73M60 80C51 92 28 84 40 81Q52 79 54 72Q34 64 38 39C41 -4 88 9 94 38Q76 36 83 53L95 73Q99 79 111 76Q107 86 89 84M38 40Q57 32 55 49L52 68Q63 67 61 82C59 112 66 115 78 109Q87 105 87 82L91 73',
        accent: 'M47 46h1M87 44h1'
    },
    {
        name: 'Docker',
        position: 'top-6 left-1/3 sm:top-0 sm:left-1/4',
        outline:
            'M6 61H75Q85 61 90 56Q84 47 91 37Q100 42 101 51L114 53Q110 64 97 64Q82 99 44 98Q10 98 6 61ZM15 55V43H79V55ZM31 43V29H63V55M47 55V16H63V29M31 43V55M18 76L22 70M23 81L29 71',
        accent: 'M36 74h1'
    },
    {
        name: 'Kubernetes',
        position: 'top-6 right-1/3 sm:top-0 sm:right-1/4',
        outline:
            'M60 7L102 27L113 73L83 110H36L7 73L18 27ZM60 30a31 31 0 1 0 0 62a31 31 0 1 0 0 -62M60 21V61L92 36M99 70L60 61L78 98M42 98L60 61L21 70M60 61L28 36',
        accent: 'M52 61L56 54H64L68 61L64 68H56Z'
    },
    {
        name: 'TypeScript',
        position: 'bottom-6 left-1/3 sm:bottom-0 sm:left-1/3',
        outline: 'M10 11L108 9L110 109L11 111ZM18 34L29 18M19 45L39 18M29 44L49 18M40 44L58 19M29 57L65 56M47 57V96',
        accent: 'M96 59C78 47 60 68 83 75S95 105 72 93'
    },
    {
        name: 'Tailwind CSS',
        position: 'right-1/3 bottom-6 sm:right-1/4 sm:bottom-0',
        outline:
            'M33 49Q49 11 79 35Q100 54 114 36Q100 73 69 51Q47 32 33 49ZM6 84Q22 46 52 70Q73 89 87 71Q73 108 42 86Q20 67 6 84Z',
        accent: 'M52 35Q62 30 76 41M44 79Q57 90 67 86'
    }
];

export function TechnologySketches() {
    return (
        <>
            {technologies.map(({ name, position, outline, accent }) => (
                <svg
                    key={name}
                    aria-label={name}
                    role="img"
                    viewBox="0 0 120 120"
                    className={`absolute size-10 motion-safe:technology-float sm:size-14 ${position}`}
                    fill="none"
                    stroke="#f5efdd"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                >
                    <g filter="url(#icon-pencil)">
                        <path d={outline} />
                        <path d={accent} stroke="#ffb020" strokeWidth="6" />
                    </g>
                </svg>
            ))}
            <svg aria-hidden="true" className="size-10 sm:size-12" viewBox="0 0 60 60">
                <defs>
                    <pattern
                        id="swiss-pencil"
                        width="7"
                        height="60"
                        patternUnits="userSpaceOnUse"
                        patternTransform="rotate(32)"
                    >
                        <rect width="7" height="60" fill="#96191b" />
                        <path d="M1 0Q0 32 2 60M5 0L4 41 5 60" stroke="#ff4141" strokeWidth="2.4" />
                    </pattern>
                    <filter id="icon-pencil">
                        <feTurbulence baseFrequency=".09" numOctaves="2" result="grain" />
                        <feDisplacementMap
                            in="SourceGraphic"
                            in2="grain"
                            scale="2.4"
                            xChannelSelector="R"
                            yChannelSelector="G"
                        />
                    </filter>
                </defs>
                <g filter="url(#icon-pencil)" strokeLinecap="round" strokeLinejoin="round">
                    <path
                        d="M6 9C22 1 37 13 54 5L53 51C36 59 22 46 6 55Z"
                        fill="url(#swiss-pencil)"
                        stroke="#ff6760"
                        strokeWidth="2"
                    />
                    <path d="M4 12L5 56M11 7Q18 4 29 7M33 54Q46 57 55 51" fill="none" stroke="#ff9991" />
                    <path
                        d="M25 14L35 15V26L46 27V36L35 35L34 46L25 45V34L14 33V24L25 25Z"
                        fill="#fffaf0"
                        stroke="#fffaf0"
                    />
                </g>
            </svg>
        </>
    );
}
