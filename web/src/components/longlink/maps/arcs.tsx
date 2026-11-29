import { MapCanvas } from './canvas';
import { coordinateError } from './data';
import * as mapcn from '@/components/mapcn/map';
import type { MapArc, MapOptions } from './types';

type ArcLayerProps = {
    data: readonly MapArc[];
    curvature?: number;
    onSelect?: (arc: MapArc) => void;
    interactive?: boolean;
};

/** Connects supplied origin and destination pairs with curved lines. */
export function ArcMap({ data, onSelect, curvature = 0.2, ...props }: MapOptions & Omit<ArcLayerProps, 'interactive'>) {
    const error =
        coordinateError(data.flatMap((arc) => [arc.from, arc.to])) ??
        (!Number.isFinite(curvature) ? 'Arc curvature must be finite.' : undefined);

    return (
        <MapCanvas {...props} empty={!data.length} error={error}>
            <ArcLayer data={data} curvature={curvature} onSelect={onSelect} interactive={props.interactive} />
        </MapCanvas>
    );
}

/** Renders origin and destination connections inside an existing map. */
export function ArcLayer({ data, onSelect, curvature = 0.2, interactive = true }: ArcLayerProps) {
    return (
        <mapcn.MapArc
            data={[...data]}
            curvature={curvature}
            interactive={interactive && Boolean(onSelect)}
            onClick={(event) => onSelect?.(event.arc)}
        />
    );
}
