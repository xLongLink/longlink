import { routeError } from './data';
import { MapCanvas } from './canvas';
import * as mapcn from '@/components/mapcn/map';
import type { MapOptions, MapRoute } from './types';

type RouteLayerProps = { data: readonly MapRoute[]; onSelect?: (route: MapRoute) => void; interactive?: boolean };

/** Draws supplied route geometry without requesting a routing service. */
export function RouteMap({ data, onSelect, ...props }: MapOptions & Omit<RouteLayerProps, 'interactive'>) {
    const error = routeError(data);

    return (
        <MapCanvas {...props} empty={!data.length} error={error}>
            <RouteLayer data={data} onSelect={onSelect} interactive={props.interactive} />
        </MapCanvas>
    );
}

/** Renders supplied routes inside an existing map. */
export function RouteLayer({ data, onSelect, interactive = true }: RouteLayerProps) {
    return (
        <>
            {data.map((route) => (
                <mapcn.MapRoute
                    key={route.id}
                    coordinates={route.coordinates}
                    interactive={interactive && Boolean(onSelect)}
                    onClick={() => onSelect?.(route)}
                />
            ))}
        </>
    );
}
