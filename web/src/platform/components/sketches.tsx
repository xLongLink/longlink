import { graphite } from '@xlonglink/core/brand';

export const container = {
    drawing: (
        <>
            <path d="M-111 -34L21 -65 98 -39 -39 -5Z" fill="url(#graphite)" />
            <path d="M-111 -34L-39 -5V75L-111 45Z" fill="#181819" />
            <path d="M-39 -5L98 -39V41L-39 75Z" fill={graphite} />
            <path d="M-105 -24L-45 0V65L-105 40Z M-75 -12V52M-92 -15V41M-58 -1V54M-98 16L-86 21M-64 30L-52 35" />
            {Array.from({ length: 10 }, (_value, index) => (
                <path
                    key={index}
                    transform={`translate(${index * 13 - 31} ${3 - index * 3.2})`}
                    d="M0 0V62L4 61V-1Z"
                    fill="url(#graphite)"
                />
            ))}
            <circle cx="77" cy="28" r="32" fill="#141415" />
        </>
    ),
    accent: 'M57 28H96M81 12L98 28 82 44'
};

export const servers = (
    <>
        {[28, -5, -38].map((offsetY) => (
            <g key={offsetY} transform={`translate(-16 ${offsetY})`}>
                <path d="M-85 -3L-8 -34 85 -12 11 21Z" fill="#242425" />
                <path d="M-85 -3L11 21V45L-85 20Z" fill="#151516" />
                <path d="M11 21L85 -12V12L11 45Z" fill="url(#graphite)" />
                <path d="M-74 9L-70 10M-62 12L-59 13M-30 20L-2 27" strokeWidth="3" />
            </g>
        ))}
    </>
);

export const deployment = {
    drawing: (
        <>
            {servers}
            <path d="M46 10V-5C46 -38 88 -38 88 -5V10" stroke="#131314" strokeWidth="12" />
            <path d="M46 10V-5C46 -38 88 -38 88 -5V10" strokeWidth="4" />
            <path d="M35 7L99 5 101 58 36 61Z" fill="#181819" />
        </>
    ),
    accent: 'M67 34C54 34 55 17 67 17S79 34 67 34L68 46'
};

export const gauge = {
    drawing: (
        <>
            <path d="M-95 45C-110 -102 109 -103 95 45Z" fill="url(#graphite)" />
            <path d="M-84 43C-99 -86 97 -87 84 43Z" fill="#151516" />
            <path d="M-96 45L-86 54H85L95 45M-112 55L104 54M-62 62H42" opacity=".6" />
            {Array.from({ length: 21 }, (_value, index) => (
                <path
                    key={index}
                    transform={`rotate(${index * 9 - 90} 0 32)`}
                    d={index % 5 ? 'M0 -41V-35' : 'M0 -41V-27'}
                />
            ))}
            <circle cy="32" r="8" fill="url(#graphite)" />
        </>
    ),
    accent: 'M5 26L42 -17 8 30M48 -36Q66 -27 73 -7'
};
