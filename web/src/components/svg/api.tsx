import { amber } from '@xlonglink/core/brand';
import { Database, Users } from 'lucide-react';

import { Servers } from '@/components/svg/servers';
import { Sketch } from '@/components/svg/sketch';

export function ApiSketch() {
    return (
        <Sketch>
            <g strokeWidth="1.8">
                <path
                    stroke={amber}
                    strokeDasharray="6 5"
                    d="M91 36H121L168 65M105 109H130L165 90M349 36H319L272 65M337 109H310L275 90"
                />
                <Users x={30} y={9} size={54} strokeWidth={1.15} />
                <Database x={358} y={8} size={51} strokeWidth={1.15} />
                <g transform="translate(69 105) scale(.34)" strokeWidth="5">
                    <Servers />
                </g>
                <path fill="var(--sketch-graphite)" d="M348 125V81H370L377 89H402V125Z" />
                <path fill="#181819" d="M348 125L356 97H411L402 125Z" />
                <path fill="var(--sketch-graphite)" d="M140 86L220 116 300 86V102L220 134 140 102Z" />
                <path fill="#181819" d="M140 86L220 55 300 86 220 117Z" />
                <path stroke={amber} d="M140 86L220 117 300 86M220 117V134" />
                <path fill="#181819" d="M179 31L220 10 261 31V79L220 100 179 79Z" />
                <path fill="var(--sketch-graphite)" d="M220 53L261 31V79L220 100Z" />
                <path d="M179 31L220 53 261 31M220 53V100" />
                <path stroke={amber} strokeWidth="3" d="M199 21L241 42V59M190 62L207 71M190 71L199 76" />
            </g>
        </Sketch>
    );
}
