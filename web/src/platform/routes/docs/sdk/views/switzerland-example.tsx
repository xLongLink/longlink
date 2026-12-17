import { switzerland, switzerlandAttribution } from './switzerland';
import { Box, Map as ViewMap, MapGeoJSON, MapControls } from '@/components/longlink';

/** Shows detailed Swiss canton boundaries without street tiles. */
export function SwitzerlandExample({ showControls }: { showControls: boolean }) {
    return (
        <Box width="100%" height={320}>
            <ViewMap
                blank
                center={[8.23, 46.8]}
                zoom={6}
                attributionControl={{ compact: true, customAttribution: switzerlandAttribution }}
            >
                <MapGeoJSON data={switzerland} linePaint={{ 'line-width': 1 }} />
                {showControls && <MapControls position="top-right" showZoom showCompass showLocate showFullscreen />}
            </ViewMap>
        </Box>
    );
}
