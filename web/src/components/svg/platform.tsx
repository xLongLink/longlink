import { DeploymentSketch } from '@/components/svg/deployment';
import { Sketch } from '@/components/svg/sketch';

export function PlatformSketch() {
    return (
        <Sketch>
            <g transform="translate(220 72) scale(.84)">
                <DeploymentSketch embedded />
            </g>
        </Sketch>
    );
}
