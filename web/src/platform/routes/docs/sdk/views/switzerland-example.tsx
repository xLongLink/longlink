import { Box, Map as ViewMap, MapControls, MapGeoJSON } from '@xlonglink/core/ui';

import { switzerland, switzerlandAttribution } from './switzerland';

/** Shows detailed Swiss canton boundaries without street tiles. */
export function SwitzerlandExample({ showControls = false }: { showControls?: boolean }) {
    return (
        <Box width="100%" height={320}>
            <ViewMap
                blank
                center={[8.23, 46.8]}
                zoom={6}
                attributionControl={{ customAttribution: switzerlandAttribution }}
            >
                <MapGeoJSON data={switzerland} linePaint={{ 'line-width': 1 }} />
                {showControls && <MapControls position="top-right" showCompass showLocate showFullscreen />}
            </ViewMap>
        </Box>
    );
}
