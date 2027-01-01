import { CardSketch } from '@/components/svg/card';

export function LicenseSketch(props: { animate?: boolean }) {
    return (
        <CardSketch {...props} accent="M89 29l12 13 29 -38M123 -20l10 -7M110 -29l3 -11">
            <g transform="rotate(-5)">
                <path d="M-103 -61H103V65H-103Z" fill="var(--sketch-graphite)" />
                <path d="M-109 -68H97V58H-109Z" fill="#161617" />
                <path d="M-108 -45H97M-97 -56h2m8 0h2m8 0h2" strokeWidth="3" />
                <path d="M-84 -24H-47M-75 -11H-16M-74 2H-33M-84 22H-27M-74 35H-52" opacity=".7" />
                <path d="M29 -16V30M38 18Q67 18 67 -4" strokeWidth="3" />
                <circle cx="29" cy="-23" r="7" />
                <circle cx="29" cy="37" r="7" />
                <circle cx="67" cy="-11" r="7" />
            </g>
        </CardSketch>
    );
}
