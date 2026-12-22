import { ContainerSketch } from './container';
import { Sketch } from './sketch';

export function BuildingSketch() {
    return (
        <Sketch>
            <g transform="translate(220 69) scale(.85)">
                <ContainerSketch embedded />
            </g>
        </Sketch>
    );
}
