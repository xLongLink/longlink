import { amber, chalk } from '@xlonglink/core/brand';

import { Loader } from './loader';

export function ChevronsSketch() {
    return (
        <Loader>
            {[-32, 0, 32].map((x, index) => (
                <path
                    key={x}
                    d={`M${x - 6} -12l12 12-12 12`}
                    stroke={x === 0 ? amber : chalk}
                    strokeWidth="7"
                    strokeLinejoin="round"
                    className="motion-safe:animate-pulse"
                    style={{ animationDelay: `${index * 300 - 2000}ms` }}
                />
            ))}
        </Loader>
    );
}
