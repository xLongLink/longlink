import type { MapMarker, MapRoute, MapArc } from '@xlonglink/core/ui';
import { Box, ArcMap, RouteMap, StreetMap, MarkerMap, ClusterMap } from '@xlonglink/core/ui';

export type MapName = 'StreetMap' | 'MarkerMap' | 'RouteMap' | 'ClusterMap' | 'ArcMap';

const locations: MapMarker[] = [
    { id: 'zurich', coordinates: [8.5417, 47.3769], label: 'Zurich', description: 'Main office' },
    { id: 'bern', coordinates: [7.4474, 46.948], label: 'Bern', description: 'Regional office' },
    { id: 'lucerne', coordinates: [8.3093, 47.0502], label: 'Lucerne', description: 'Service center' }
];
const routes: MapRoute[] = [
    {
        id: 'delivery',
        coordinates: [
            [8.5417, 47.3769],
            [8.3093, 47.0502],
            [7.4474, 46.948]
        ]
    }
];
const arcs: MapArc[] = locations
    .slice(1)
    .map((location) => ({ id: `zurich-${location.id}`, from: locations[0].coordinates, to: location.coordinates }));
const clusterLocations: MapMarker[] = locations.flatMap((location) =>
    Array.from({ length: 12 }, (_value, index) => ({
        id: `${location.id}-${index}`,
        label: `${location.label} ${index + 1}`,
        coordinates: [
            location.coordinates[0] + (index % 4) * 0.025,
            location.coordinates[1] + Math.floor(index / 4) * 0.02
        ]
    }))
);

export function MapExample({ name }: { name: MapName }) {
    const options = {
        center: [8.23, 46.8],
        zoom: 5.8,
        controls: true,
        interactive: true,
        'aria-label': name.replaceAll(/(?<lower>[a-z])(?<upper>[A-Z])/gu, '$<lower> $<upper>')
    } satisfies Parameters<typeof StreetMap>[0];

    return (
        <Box width="100%" height={320}>
            {name === 'StreetMap' && <StreetMap {...options} />}
            {name === 'MarkerMap' && <MarkerMap {...options} data={locations} />}
            {name === 'RouteMap' && <RouteMap {...options} data={routes} />}
            {name === 'ClusterMap' && <ClusterMap {...options} data={clusterLocations} />}
            {name === 'ArcMap' && <ArcMap {...options} data={arcs} />}
        </Box>
    );
}
