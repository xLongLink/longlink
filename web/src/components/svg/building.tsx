import { ContainerSketch } from '@/components/svg/container';
import { Sketch } from '@/components/svg/sketch';

export function BuildingSketch() {
    return (
        <Sketch>
            <g transform="translate(220 69) scale(.85)">
                <ContainerSketch embedded />
            </g>
        </Sketch>
    );
}
