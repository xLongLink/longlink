import { CardSketch } from '@/components/svg/card';

export function GaugeSketch(props: { animate?: boolean }) {
    return (
        <CardSketch {...props} accent="M5 26L42 -17 8 30M48 -36Q66 -27 73 -7">
            <path d="M-95 45C-110 -102 109 -103 95 45Z" fill="var(--sketch-graphite)" />
            <path d="M-84 43C-99 -86 97 -87 84 43Z" fill="#151516" />
            <path d="M-96 45L-86 54H85L95 45M-112 55L104 54M-62 62H42" opacity=".6" />
            {Array.from({ length: 21 }, (_value, index) => (
                <path
                    key={index}
                    transform={`rotate(${index * 9 - 90} 0 32)`}
                    d={index % 5 ? 'M0 -41V-35' : 'M0 -41V-27'}
                />
            ))}
            <circle cy="32" r="8" fill="var(--sketch-graphite)" />
        </CardSketch>
    );
}
