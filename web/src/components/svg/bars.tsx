import { amber, chalk } from '@xlonglink/core/brand';

import { Loader } from './loader';

export function BarsSketch() {
    return (
        <Loader>
            {[14, 26, 38, 26, 14].map((height, index) => (
                <path
                    key={index}
                    d={`M${index * 19 - 38} ${-height}v${height * 2}`}
                    stroke={index === 2 ? amber : chalk}
                    strokeWidth="8"
                    className="motion-safe:animate-pulse"
                    style={{ animationDelay: `${index * 200 - 2000}ms` }}
                />
            ))}
        </Loader>
    );
}
