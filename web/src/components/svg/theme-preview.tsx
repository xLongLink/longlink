import { amber, chalk } from '@xlonglink/core/brand';
import { useSketchTexture } from '@xlonglink/core/brand/drawing';

const darkPaper = '#181819';

function DashboardSketch({ dark = false }: { dark?: boolean }) {
    return (
        <g
            transform="rotate(-5 90 60)"
            stroke={dark ? chalk : darkPaper}
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
        >
            <path d="M24 22H160V106H24Z" fill="var(--sketch-graphite)" />
            <path d="M19 17H155V101H19Z" fill={dark ? darkPaper : chalk} />
            <path d="M19 35H155M29 26h1m7 0h1m7 0h1M47 35V101" />
            <path d="M28 48H38M28 58H35M28 68H38M60 85H91M106 85H139" opacity=".7" />
            <path d="M60 72L80 58 97 66 119 50 138 55" stroke={amber} strokeWidth="3.5" />
        </g>
    );
}

export function ThemePreview({ theme }: { theme: 'light' | 'dark' | 'system' }) {
    const texture = useSketchTexture('graphite');
    return (
        <svg style={texture.style} aria-hidden="true" viewBox="0 0 180 120" className="w-40 max-w-full rounded-md">
            {texture.defs}
            <rect width="180" height="120" fill={chalk} />
            {theme !== 'dark' && (
                <g filter={texture.filter}>
                    <DashboardSketch />
                </g>
            )}
            {theme !== 'light' && (
                <g clipPath={theme === 'system' ? 'polygon(65% 0,100% 0,100% 100%,35% 100%)' : undefined}>
                    <rect width="180" height="120" fill={darkPaper} />
                    <g filter={texture.filter}>
                        <DashboardSketch dark />
                    </g>
                </g>
            )}
        </svg>
    );
}
