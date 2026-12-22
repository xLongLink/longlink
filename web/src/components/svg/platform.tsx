import { DeploymentSketch } from './deployment';
import { Sketch } from './sketch';

export function PlatformSketch() {
    return (
        <Sketch>
            <g transform="translate(220 72) scale(.84)">
                <DeploymentSketch embedded />
            </g>
        </Sketch>
    );
}
