const layers = [
    { name: 'General purpose', top: 141, bottom: 196, offsetY: 312, label: -158 },
    { name: 'Your industry', top: 92, bottom: 141, offsetY: 218, label: 146 },
    { name: 'Your country', top: 49, bottom: 92, offsetY: 132, label: -120 },
    { name: 'Your company', top: 0, bottom: 49, offsetY: 22, label: 104 }
];

/** Separate the four levels of customization, from shared tools to company-specific rules. */
export function Pyramid() {
    return (
        <svg
            viewBox="-164 -14 740 484"
            role="img"
            aria-label="A pyramid with three layers for general software, industry needs, and country rules. A gold tip represents how your company works."
            className="mx-auto w-full max-w-2xl overflow-visible"
            strokeLinejoin="round"
            strokeLinecap="round"
        >
            <defs>
                <radialGradient id="pyramid-glow">
                    <stop stopColor="#ffaf20" stopOpacity=".25" />
                    <stop offset="1" stopColor="#ffaf20" stopOpacity="0" />
                </radialGradient>
                <pattern
                    id="pyramid-hatch"
                    width="10"
                    height="84"
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(35)"
                >
                    <path
                        d="M2 0Q0 44 2 84M6 0L7 28 6 84M9 15L9 65"
                        stroke="#f5efdd"
                        strokeWidth="1.35"
                        opacity=".32"
                    />
                </pattern>
                <filter id="pyramid-pencil">
                    <feTurbulence baseFrequency=".09" numOctaves="3" result="grain" />
                    <feDisplacementMap
                        in="SourceGraphic"
                        in2="grain"
                        scale="5"
                        xChannelSelector="R"
                        yChannelSelector="G"
                    />
                </filter>
            </defs>
            <circle cx="220" cy="77" r="116" fill="url(#pyramid-glow)" />
            {layers.map(({ name, top, bottom, offsetY, label }, index) => {
                const tip = top === 0;
                const end = (top + bottom) / 2 + (tip ? 24 : 14);
                const height = (bottom - top) * 1.55;
                const edge = (width: number) => `${-width} 0 L${width * 0.16} ${width * 0.31} L${width} 0`;
                const face = `M${-top} 0 L${top * 0.16} ${top * 0.31} L${bottom * 0.16} ${height + bottom * 0.31} L${-bottom} ${height}Z`;
                return (
                    <g key={name} transform={`translate(220 ${offsetY})`} color={tip ? '#ffb020' : '#f5efdd'}>
                        <path
                            transform={`scale(${Math.sign(label)} 1)`}
                            d={`M${Math.abs(label) + 100} 10 Q${end + 52} 3 ${end} ${height / 2} l9 -18 M${end} ${height / 2} l20 -1`}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={tip ? 3 : 2}
                            opacity={tip ? 1 : 0.8}
                        />
                        <text
                            x={label}
                            y="-4"
                            textAnchor={label < 0 ? 'end' : 'start'}
                            className="font-handwritten"
                            fontSize="35"
                            fontWeight={tip ? 700 : 500}
                            fill="currentColor"
                        >
                            {name}
                        </text>
                        <g className={tip ? 'motion-safe:float-tip' : undefined}>
                            <g
                                className="motion-safe:assemble-layer"
                                style={{ animationDelay: `${index * 110}ms` }}
                                filter="url(#pyramid-pencil)"
                                stroke="currentColor"
                                strokeWidth="2"
                                fill="none"
                            >
                                <path d={`M${edge(top)}L0 ${-top * 0.2}Z`} fill="#272729" />
                                <path
                                    d={`M${top * 0.16} ${top * 0.31}L${top} 0L${bottom} ${height}L${bottom * 0.16} ${height + bottom * 0.31}Z`}
                                    fill={tip ? '#80500d' : '#121314'}
                                />
                                <path d={face} fill={tip ? '#ce870d' : '#28282a'} />
                                <path d={face} fill="url(#pyramid-hatch)" />
                                <path
                                    d={`M${-bottom - 6} ${height - 3}L${bottom * 0.16} ${height + bottom * 0.31 + 3}L${bottom + 5} ${height - 2}`}
                                    opacity=".55"
                                    strokeWidth="1.4"
                                />
                                {tip && (
                                    <path d="M-44 10l-17 -12M-30 -3l-6 -13M33 1l13 -15M42 16l20 -8" strokeWidth="3" />
                                )}
                            </g>
                        </g>
                    </g>
                );
            })}
        </svg>
    );
}
