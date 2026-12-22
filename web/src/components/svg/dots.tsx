import { amber, chalk } from '@xlonglink/core/brand';

import { Loader } from './loader';

export function DotsSketch() {
    return (
        <Loader>
            {[-32, 0, 32].map((x, index) => (
                <circle
                    key={x}
                    cx={x}
                    cy="4"
                    r="8"
                    fill={x === 0 ? amber : chalk}
                    className="[transform-box:fill-box] motion-safe:animate-bounce"
                    style={{ animationDelay: `${index * 150 - 1000}ms` }}
                />
            ))}
        </Loader>
    );
}
