export function Servers() {
    return (
        <>
            {[28, -5, -38].map((offsetY) => (
                <g key={offsetY} transform={`translate(-16 ${offsetY})`}>
                    <path d="M-85 -3L-8 -34 85 -12 11 21Z" fill="#242425" />
                    <path d="M-85 -3L11 21V45L-85 20Z" fill="#151516" />
                    <path d="M11 21L85 -12V12L11 45Z" fill="var(--sketch-graphite)" />
                    <path d="M-74 9L-70 10M-62 12L-59 13M-30 20L-2 27" strokeWidth="3" />
                </g>
            ))}
        </>
    );
}
